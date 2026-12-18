/** 引用回复消息解析与原消息定位：同时支持标准 SDK REPLY（referenceMsgId）与历史 Markdown 引用回退。 */

import type { IMClient } from "@astro/sdk/browser";

/**
 * 仅在指定的消息滚动容器内部将目标消息滚动至可视区居中位置。
 * 严禁使用 `Element.scrollIntoView()`，否则浏览器会连带滚动外层 `overflow: hidden` 壳层或 `window`，导致顶栏被顶出视口。
 */
export function scrollChildIntoContainerCenter(
  container: HTMLElement | null,
  target: HTMLElement | null,
  behavior: ScrollBehavior = "smooth",
) {
  if (!container || !target) return;
  const containerRect = container.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const desiredTop =
    container.scrollTop +
    (targetRect.top - containerRect.top) -
    Math.max(0, (container.clientHeight - targetRect.height) / 2);
  container.scrollTo({
    top: Math.max(0, desiredTop),
    behavior,
  });
}
type ReplyConvType = NonNullable<Parameters<IMClient["message"]["reply"]>[0]["conversationType"]>;
export const REPLY_CONV_TYPE_SINGLE = 1 as unknown as ReplyConvType;
export const REPLY_CONV_TYPE_CHANNEL = 4 as unknown as ReplyConvType;

export interface ReplyTargetDraft {
  id: string;
  serverMsgId?: string;
  seq?: number;
  author: string;
  preview: string;
  /** 被引用消息的 SDK MessageType（0 = TEXT, 1 = IMAGE） */
  messageType?: number;
}

export interface ExtractedReplyMeta {
  quote?: string;
  replyToId?: string;
  /** REPLY 嵌套真实消息载荷（文本或图片等） */
  innerPayload?: Record<string, unknown>;
  /** 剥离历史 `> 引用\n` 前缀后的纯回复正文 */
  bodyText?: string;
}

const LEGACY_MARKDOWN_QUOTE_RE = /^>\s*([^\n]+)\n([\s\S]+)$/;

export function formatReplyQuoteLabel(author: string, preview: string): string {
  const cleanAuthor = author.trim();
  const cleanPreview = preview.replace(/\s+/g, " ").trim().slice(0, 48) || "[消息]";
  return cleanAuthor ? `${cleanAuthor}：${cleanPreview}` : cleanPreview;
}

/**
 * 从 SDK 消息 payload（或旧版 `> 作者：摘要\n正文` 文本）提取引用摘要、原消息 serverMsgId 与实际正文载荷。
 */
export function extractReplyFromPayload(
  payload?: Record<string, unknown>,
  fallbackPreview?: string,
): ExtractedReplyMeta {
  if (!payload || typeof payload !== "object") {
    if (fallbackPreview) {
      const legacy = fallbackPreview.match(LEGACY_MARKDOWN_QUOTE_RE);
      if (legacy) {
        return {
          quote: legacy[1].trim(),
          bodyText: legacy[2],
        };
      }
    }
    return {};
  }

  const refId =
    typeof payload.referenceMsgId === "string" && payload.referenceMsgId.trim()
      ? payload.referenceMsgId.trim()
      : undefined;
  const refContent =
    typeof payload.referenceContent === "string" && payload.referenceContent.trim()
      ? payload.referenceContent.trim()
      : undefined;
  const inner =
    typeof payload.message === "object" && payload.message !== null
      ? (payload.message as Record<string, unknown>)
      : undefined;
  const replyContent =
    typeof payload.replyContent === "string" && payload.replyContent.trim()
      ? payload.replyContent
      : typeof inner?.content === "string" && inner.content.trim()
        ? inner.content
        : typeof inner?.text === "string" && inner.text.trim()
          ? inner.text
          : undefined;

  if (refId || refContent || replyContent !== undefined || inner) {
    return {
      quote: refContent,
      replyToId: refId,
      innerPayload: inner,
      bodyText: replyContent,
    };
  }

  const rawContent =
    typeof payload.content === "string"
      ? payload.content
      : typeof payload.text === "string"
        ? payload.text
        : fallbackPreview;

  if (typeof rawContent === "string") {
    const legacy = rawContent.match(LEGACY_MARKDOWN_QUOTE_RE);
    if (legacy) {
      return {
        quote: legacy[1].trim(),
        bodyText: legacy[2],
      };
    }
  }

  return {};
}

export interface LocatableMessageLike {
  id: string;
  serverMsgId?: string;
  author?: string;
  text: string;
  isImage?: boolean;
  imageUrl?: string;
}

/**
 * 在消息列表中定位被引用消息：
 * 1. 优先精确匹配 `replyToId`（`id` 或 `serverMsgId`）；
 * 2. 无 `replyToId` 的历史 Markdown 引用，从当前消息向前逆序匹配最近一条 `作者 + 摘要前缀` 吻合的原消息。
 */
export function findQuotedTargetMessage<T extends LocatableMessageLike>(
  messages: readonly T[],
  options: {
    replyToId?: string;
    quote?: string | null;
    fromIndex?: number;
  },
): T | undefined {
  const targetId = options.replyToId?.trim();
  if (targetId) {
    const exact = messages.find(
      (m) => m.id === targetId || (m.serverMsgId && m.serverMsgId === targetId),
    );
    if (exact) return exact;
  }

  const rawQuote = options.quote?.trim();
  if (!rawQuote) return undefined;

  const sepIdx = rawQuote.indexOf("：");
  const colonIdx = sepIdx >= 0 ? sepIdx : rawQuote.indexOf(":");
  const expectedAuthor = colonIdx > 0 ? rawQuote.slice(0, colonIdx).trim() : "";
  const snippet = (colonIdx > 0 ? rawQuote.slice(colonIdx + 1) : rawQuote).trim();
  if (!snippet) return undefined;

  const startIdx =
    typeof options.fromIndex === "number" && options.fromIndex >= 0
      ? Math.min(options.fromIndex - 1, messages.length - 1)
      : messages.length - 1;

  const matchesSnippet = (m: T): boolean => {
    const normalizedText = m.text.replace(/\s+/g, " ").trim();
    if (normalizedText && normalizedText.startsWith(snippet)) return true;
    if ((m.isImage || m.imageUrl) && (snippet === "[图片]" || snippet === "[Image]" || snippet === "[画像]")) {
      return true;
    }
    return false;
  };

  for (let i = startIdx; i >= 0; i -= 1) {
    const candidate = messages[i];
    if (!candidate) continue;
    if (expectedAuthor && candidate.author && candidate.author.trim() !== expectedAuthor) {
      continue;
    }
    if (matchesSnippet(candidate)) {
      return candidate;
    }
  }

  // 若用户改过昵称导致 expectedAuthor 与当前缓存名字不同，退回仅按摘要前缀逆序匹配一次
  if (expectedAuthor) {
    for (let i = startIdx; i >= 0; i -= 1) {
      const candidate = messages[i];
      if (candidate && matchesSnippet(candidate)) {
        return candidate;
      }
    }
  }

  return undefined;
}
