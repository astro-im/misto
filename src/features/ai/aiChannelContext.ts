/**
 * 频道 AI 技能（总结 / 聊转干货 / 频道问答）上下文隔离纯函数：
 * 1. 严格校验本地消息列表的真实归属 channelId，杜绝跨频道/跨页签串台；
 * 2. 统一过滤撤回消息与纯图片占位消息，避免空文本轮次触发服务端记忆/Few-Shot 幻觉。
 */

import type { CandidateChannel } from "@/features/cosmos/channelSelection";
import { pickInitialChannelId } from "@/features/cosmos/channelSelection";

export interface MinimalChannelMessage {
  authorId?: string;
  author: string;
  text: string;
  recalled?: boolean;
  isImage?: boolean;
  sentAtMs?: number;
}

export interface AiChatTurnSeed {
  senderId?: string;
  senderName?: string;
  role: 0;
  content: string;
  sendTime?: number;
}

export interface TargetTextChannelInput<T extends CandidateChannel & { name: string }> {
  channels: readonly T[];
  activeChannelId?: string | null;
  explicitChannelId?: string | null;
  explicitChannelName?: string | null;
  hubOpen?: boolean;
}

/** 从频道消息快照提取最近 N 条有效文字对话轮次（排除已撤回与纯图片消息）。 */
export function buildAiTurnsFromMessages(
  messages: readonly MinimalChannelMessage[],
  limit = 20,
): AiChatTurnSeed[] {
  return messages
    .filter((m) => !m.recalled && !m.isImage && m.text.trim().length > 0)
    .slice(-limit)
    .map((m) => ({
      ...(m.authorId ? { senderId: m.authorId } : {}),
      ...(m.author ? { senderName: m.author } : {}),
      role: 0 as const,
      content: m.text.trim(),
      ...(m.sentAtMs ? { sendTime: m.sentAtMs } : {}),
    }));
}

/**
 * 解析 AI 总结/聊转干货的目标文字频道：
 * - 在社群大厅（hubOpen = true）且未显式传入频道时返回 null，避免偷偷读取后台旧频道；
 * - 若当前 activeChannelId 停留在语音频道，自动回落到当前社群首个可访问文字频道。
 */
export function resolveTargetAiTextChannel<T extends CandidateChannel & { name: string }>({
  channels,
  activeChannelId,
  explicitChannelId,
  explicitChannelName,
  hubOpen,
}: TargetTextChannelInput<T>): { id: string; name: string } | null {
  if (explicitChannelId) {
    const matched = channels.find((c) => c.id === explicitChannelId);
    if (matched && matched.channelType === "voice") {
      return null;
    }
    return {
      id: explicitChannelId,
      name: explicitChannelName || matched?.name || "当前频道",
    };
  }

  if (hubOpen) {
    return null;
  }

  const active = channels.find((c) => c.id === activeChannelId);
  if (active && active.channelType !== "voice") {
    return { id: active.id, name: active.name };
  }

  const fallbackId = pickInitialChannelId(channels);
  const fallback = channels.find((c) => c.id === fallbackId && c.channelType !== "voice");
  return fallback ? { id: fallback.id, name: fallback.name } : null;
}

/** 判断内存中的 channelMessagesAtom 是否严格归属于目标频道（防止切频道窗口期或跨页签读到旧频道记录）。 */
export function canReuseLocalChannelMessages(
  targetChannelId: string,
  ownerChannelId: string,
): boolean {
  return Boolean(targetChannelId && ownerChannelId && targetChannelId === ownerChannelId);
}

/** 构造隔离服务端跨频道记忆与 Few-Shot 示例干扰的频道技能指令。 */
export function buildScopedChannelSkillPrompt(
  mode: "summarize" | "chatToPost",
  channelName: string,
  customPrompt?: string,
): string {
  const cleanName = channelName.trim() || "当前频道";
  const baseTask =
    customPrompt?.trim() ||
    (mode === "chatToPost"
      ? `把【#${cleanName}】频道刚才的真实讨论整理成一篇结构化干货帖草稿`
      : `总结【#${cleanName}】频道最近的真实讨论要点`);

  return `${baseTask}（重要约束：请严格仅依据本次提供的【#${cleanName}】频道对话轮次生成，忽略任何历史记忆摘要或与上述对话无关的示例话题，切勿编造对话中未出现的人名与事件）。`;
}
