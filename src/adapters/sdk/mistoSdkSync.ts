"use client";
/** @astro/sdk 实时同步与数据拉取层：已登录时将宇宙、频道、干货、私聊、联系人、黑名单与通话全部接入真实后端。 */
import { useEffect, useRef } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import type { IMClient } from "@astro/sdk/browser";
import { useMistoSdk } from "./MistoSdkProvider";
import {
  activeSpaceTabAtom,
  drawerAtom,
  hubOpenAtom,
  localeAtom,
  notifPrefsAtom,
} from "@/shared/state/appAtoms";
import { featureFlags } from "@/shared/config/features";
import {
  clearLastShellView,
  readLastShellView,
  resolveInitialShellView,
  writeLastShellView,
} from "@/shared/lib/lastViewStorage";
import { formatMessagePreview } from "@/shared/lib/formatMessagePreview";
import { extractReplyFromPayload } from "@/shared/lib/messageReply";
import { playMistoSound } from "@/shared/lib/sound";
import {
  isKnownSelfMessageId,
  isRecentlySelfSent,
  isRecentlySelfSentGlobal,
  isSelfUserId,
} from "@/shared/lib/selfSendGuard";
import { formatSystemNotification } from "@/shared/lib/formatSystemNotification";
import { showDesktopNotification } from "@/shared/lib/desktopNotification";
import { describeCallRecord, parseCallRecord } from "@/shared/lib/callRecord";
import { applyCallPush, pickPendingCall } from "@/features/voice/model/callFlow";
import {
  DEFAULT_ROLES,
  type CosmosChannel,
  type CosmosRole,
} from "@/features/cosmos/permissions";
import { pickInitialChannelId } from "@/features/cosmos/channelSelection";
import {
  createCommunityMemberChangeDebouncer,
  mapCmtyMemberToCosmosMember,
} from "@/features/cosmos/communityPresence";
import {
  activeCallAtom,
  activeChannelIdAtom,
  activeCosmosKeyAtom,
  activeDmPeerIdAtom,
  blockedUsersAtom,
  channelGroupsAtom,
  channelHasMoreHistoryAtom,
  channelMessagesAtom,
  channelMessagesOwnerIdAtom,
  channelsAtom,
  coldStartModeAtom,
  cosmosInitialAttemptUserAtom,
  cosmosListAtom,
  cosmosMembersAtom,
  cosmosViewHydratedUserAtom,
  dmPeersAtom,
  forumPostsAtom,
  friendRequestsAtom,
  incomingAlertsAtom,
  joinRequestsAtom,
  pendingDeepLinkCosmosAtom,
  personaAtom,
  profileInfoAtom,
  rolesAtom,
  sdkSyncingAtom,
  systemNotifUnreadAtom,
  systemNotificationsAtom,
  toastAtom,
  type ActiveCallState,
  type ChannelMessage,
  type CosmosItem,
  type CosmosMember,
  type DmPeer,
  type ForumPost,
  type IncomingMessageAlert,
  type MediaEncryptionPayload,
  type PersonaRole,
  type SystemNotifItem,
} from "@/features/cosmos/model/mistoStore";

const CHANNEL_UNREAD_STORAGE_PREFIX = "misto.channel_unread.v1.";

function readCosmosQueryFromLocation(): string {
  if (typeof window === "undefined") return "";
  try {
    return new URLSearchParams(window.location.search).get("cosmos")?.trim() || "";
  } catch {
    return "";
  }
}

function readChannelUnreadMap(userId: string): Record<string, number> {
  if (typeof window === "undefined" || !userId) return {};
  try {
    const raw = window.localStorage.getItem(`${CHANNEL_UNREAD_STORAGE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = Math.floor(n);
    }
    return out;
  } catch {
    return {};
  }
}

function writeChannelUnreadMap(userId: string, map: Record<string, number>) {
  if (typeof window === "undefined" || !userId) return;
  try {
    const cleaned: Record<string, number> = {};
    for (const [k, v] of Object.entries(map)) {
      if (v > 0) cleaned[k] = Math.floor(v);
    }
    window.localStorage.setItem(`${CHANNEL_UNREAD_STORAGE_PREFIX}${userId}`, JSON.stringify(cleaned));
  } catch {
    /* ignore quota errors */
  }
}

function updateStoredChannelUnread(userId: string, channelId: string, nextCount: number) {
  if (!userId || !channelId) return;
  const map = readChannelUnreadMap(userId);
  if (nextCount <= 0) {
    delete map[channelId];
  } else {
    map[channelId] = Math.floor(nextCount);
  }
  writeChannelUnreadMap(userId, map);
}

const AVATAR_COLORS = ["#5B5BF0", "#FB7185", "#F59E0B", "#0EA5E9", "#10B981", "#8B5CF6"];
const GRADIENTS = [
  "radial-gradient(120% 100% at 15% 20%, rgba(129,140,248,0.42) 0%, rgba(56,189,248,0.22) 48%, rgba(244,114,182,0.18) 100%), linear-gradient(135deg,#1e2444,#2d3561)",
  "radial-gradient(120% 100% at 85% 20%, rgba(192,132,252,0.4) 0%, rgba(244,114,182,0.22) 52%, rgba(99,102,241,0.18) 100%), linear-gradient(135deg,#2a1f3d,#3b2954)",
  "radial-gradient(120% 100% at 20% 80%, rgba(52,211,153,0.35) 0%, rgba(56,189,248,0.24) 55%, rgba(99,102,241,0.16) 100%), linear-gradient(135deg,#132a2e,#1e3a4c)",
  "radial-gradient(120% 100% at 75% 15%, rgba(251,146,60,0.34) 0%, rgba(244,114,182,0.24) 50%, rgba(139,92,246,0.2) 100%), linear-gradient(135deg,#2e2030,#3d2645)",
  "radial-gradient(120% 100% at 25% 25%, rgba(96,165,250,0.38) 0%, rgba(167,139,250,0.25) 55%, rgba(248,113,113,0.16) 100%), linear-gradient(135deg,#1b2640,#2a2c52)",
];

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function formatShortTime(tsMs?: number): string {
  if (!tsMs) return "刚刚";
  const d = new Date(tsMs);
  if (Number.isNaN(d.getTime())) return "刚刚";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function getDateKey(tsMs?: number): string {
  const d = tsMs ? new Date(tsMs) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatDateDivider(tsMs?: number): string {
  const d = tsMs ? new Date(tsMs) : new Date();
  if (Number.isNaN(d.getTime())) return "今天";
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((todayStart - targetStart) / 86_400_000);
  if (diffDays === 0) return "今天";
  if (diffDays === 1) return "昨天";
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

export function extractPayloadText(payload?: Record<string, unknown>, fallback = ""): string {
  if (!payload) return fallback;
  // NET_CALL 记录没有 content，必须在通用兜底前识别，否则会显示成 [消息]。
  const callRecord = parseCallRecord(payload);
  if (callRecord) return describeCallRecord(callRecord);
  const replyMeta = extractReplyFromPayload(payload, fallback);
  if (typeof replyMeta.bodyText === "string" && replyMeta.bodyText.trim()) {
    return replyMeta.bodyText;
  }
  const inner = replyMeta.innerPayload;
  if (inner && typeof inner.originalUrl === "string") return "[图片]";
  const content = payload.content ?? payload.text ?? payload.preview;
  if (typeof content === "string" && content.trim()) return content;
  if (typeof payload.originalUrl === "string") return "[图片]";
  return fallback || "[消息]";
}

function toUint8Array(raw: unknown): Uint8Array | undefined {
  if (!raw) return undefined;
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return new Uint8Array(raw as number[]);
  if (typeof raw === "object" && raw !== null) {
    const obj = raw as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
      return new Uint8Array(keys.map((k) => Number(obj[k])));
    }
  }
  return undefined;
}

function normalizeEncryption(raw: unknown): MediaEncryptionPayload | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const algorithm = typeof obj.algorithm === "string" ? obj.algorithm.trim() : "";
  const key = toUint8Array(obj.key);
  const iv = toUint8Array(obj.iv);
  if (!algorithm || !key?.length || !iv?.length) return undefined;
  const ciphertextSha256 = toUint8Array(obj.ciphertextSha256);
  const mimeType = typeof obj.mimeType === "string" ? obj.mimeType.trim() : undefined;
  return {
    algorithm,
    key,
    iv,
    ...(mimeType ? { mimeType } : {}),
    ...(ciphertextSha256?.length ? { ciphertextSha256 } : {}),
  };
}

export function extractImagePayload(payload?: Record<string, unknown>): {
  imageUrl?: string;
  thumbnailUrl?: string;
  originalEncryption?: MediaEncryptionPayload;
  thumbnailEncryption?: MediaEncryptionPayload;
} {
  if (!payload || typeof payload !== "object") return {};
  const source =
    typeof payload.originalUrl === "string" || typeof payload.thumbnailUrl === "string"
      ? payload
      : typeof payload.message === "object" && payload.message !== null
        ? (payload.message as Record<string, unknown>)
        : payload;
  const originalUrl =
    typeof source.originalUrl === "string" && source.originalUrl.trim()
      ? source.originalUrl.trim()
      : undefined;
  const thumbnailUrl =
    typeof source.thumbnailUrl === "string" && source.thumbnailUrl.trim()
      ? source.thumbnailUrl.trim()
      : undefined;
  if (!originalUrl && !thumbnailUrl) return {};
  return {
    imageUrl: originalUrl || thumbnailUrl,
    thumbnailUrl,
    originalEncryption: normalizeEncryption(source.originalEncryption),
    thumbnailEncryption: normalizeEncryption(source.thumbnailEncryption),
  };
}

/**
 * 聊天附件下载必须带正一序号；实时新消息首帧可能还没写入 conversationSeq，
 * 先查本地消息库补齐，避免加密图片直接落到“加载失败”占位。
 */
export async function resolveChatAttachmentSeq(
  client: IMClient,
  conversationId: string,
  serverMsgId: string | undefined,
  seq: number | undefined,
): Promise<number> {
  if (typeof seq === "number" && Number.isSafeInteger(seq) && seq > 0) return seq;
  if (!serverMsgId) return 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const stored = await client.findByServerId(conversationId, serverMsgId);
      const storedSeq = stored?.conversationSeq ?? 0;
      if (Number.isSafeInteger(storedSeq) && storedSeq > 0) return storedSeq;
    } catch {
      /* 本地库未就绪时短暂重试 */
    }
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  return 0;
}

export interface ResolvedUserProfile {
  nickname: string;
  avatar?: string;
}

function isRealNickname(name: string | undefined | null, userId: string): name is string {
  const trimmed = name?.trim();
  return Boolean(trimmed && trimmed !== userId);
}

/** 批量解析 userId -> 真实用户昵称与头像 URL，优先用缓存，缺失或仅为 userId 占位时再批量请求 batchPublicInfo。 */
export async function resolveUserProfiles(
  client: IMClient | null,
  userIds: readonly string[],
): Promise<Map<string, ResolvedUserProfile>> {
  const result = new Map<string, ResolvedUserProfile>();
  if (!client) return result;

  const unique = Array.from(new Set(userIds.map((id) => id?.trim()).filter(Boolean) as string[]));
  const missing: string[] = [];

  for (const id of unique) {
    const cached = client.user.getCachedProfile(id);
    if (isRealNickname(cached?.nickname, id)) {
      result.set(id, { nickname: cached.nickname.trim(), avatar: cached.avatar || undefined });
    } else {
      missing.push(id);
    }
  }

  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    try {
      const profiles = await client.user.batchPublicInfo(batch);
      for (const p of profiles ?? []) {
        if (p?.userId) {
          const liveNick = isRealNickname(p.nickname, p.userId)
            ? p.nickname.trim()
            : client.user.resolveDisplayName(p.userId);
          result.set(p.userId, {
            nickname: liveNick,
            avatar: p.avatar || undefined,
          });
        }
      }
    } catch {
      /* 批量资料查询失败时回退到 resolveDisplayName */
    }
  }

  for (const id of unique) {
    if (!result.has(id)) {
      result.set(id, { nickname: client.user.resolveDisplayName(id) });
    }
  }

  return result;
}

export async function resolveUserNames(
  client: IMClient | null,
  userIds: readonly string[],
): Promise<Map<string, string>> {
  const profiles = await resolveUserProfiles(client, userIds);
  const map = new Map<string, string>();
  for (const [id, p] of profiles.entries()) {
    map.set(id, p.nickname);
  }
  return map;
}

export function mapCommunityToCosmos(
  raw: {
    communityId: string;
    communityName: string;
    communityAvatar?: string;
    description?: string;
    memberCount?: number;
    ownerId?: string;
    visibility?: string;
    accessRule?: "open" | "apply" | "invite";
    appearance?: { banner?: string; themeColor?: string };
    topicCategory?: { name?: string };
    topicCategories?: string[];
    isMember?: boolean;
  },
  joined: boolean,
  index: number,
): CosmosItem {
  const name = raw.communityName || "未命名社群";
  const themeColor = raw.appearance?.themeColor?.trim() || undefined;
  return {
    key: raw.communityId,
    cat: raw.topicCategory?.name?.trim() || raw.topicCategories?.[0]?.trim() || "综合",
    name,
    avatar: Array.from(name.trim())[0] || "宇",
    avatarUrl: raw.communityAvatar?.trim() || undefined,
    bannerUrl: raw.appearance?.banner?.trim() || undefined,
    themeColor,
    gradient: themeColor
      ? `linear-gradient(135deg,${themeColor},#6366F1)`
      : GRADIENTS[index % GRADIENTS.length],
    vis: raw.visibility === "private" || raw.visibility === "linkOnly" ? "私密" : "公开",
    accessRule: raw.accessRule,
    members: raw.memberCount ?? 1,
    online: 0,
    joined,
    desc: raw.description || "由成员共建的兴趣社群",
    sampleCh: "#综合交流 · #干货沉淀",
    headline: `欢迎回到「${name}」，实时消息与干货已同步。`,
    voiceTitle: `${name} · 主题语音房`,
    ownerId: raw.ownerId,
  };
}

function mapRoleCode(code?: string): PersonaRole {
  if (!code) return "member";
  const lower = code.toLowerCase();
  if (lower.includes("owner")) return "owner";
  if (lower.includes("admin")) return "admin";
  return "member";
}

async function withTransientRetry<T>(
  task: () => Promise<T>,
  retries = 1,
  delayMs = 700,
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await task();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

export async function syncCosmosList(client: IMClient): Promise<CosmosItem[]> {
  const [joinedRes, discoverRes] = await Promise.allSettled([
    withTransientRetry(
      () => client.cmty.listJoined({ page: 1, pageSize: 50 }, { timeoutMs: 6_000 }),
      1,
      600,
    ),
    withTransientRetry(
      () => client.cmty.discover({ page: 1, pageSize: 50 }, { timeoutMs: 6_000 }),
      1,
      600,
    ),
  ]);

  // 严禁把 listJoined 超时/断网失败静默吞成“0 个已加入社群”，否则会把老用户误判推入冷启动欢迎页
  if (joinedRes.status === "rejected") {
    throw joinedRes.reason instanceof Error
      ? joinedRes.reason
      : new Error("拉取已加入社群列表失败");
  }

  const joinedMap = new Map<string, CosmosItem>();
  const joinedList = joinedRes.value.communities ?? [];
  joinedList.forEach((c, idx) => {
    joinedMap.set(c.communityId, mapCommunityToCosmos(c, true, idx));
  });

  const discoverList = discoverRes.status === "fulfilled" ? discoverRes.value.communities ?? [] : [];
  discoverList.forEach((c, idx) => {
    if (!joinedMap.has(c.communityId)) {
      joinedMap.set(c.communityId, mapCommunityToCosmos(c, Boolean(c.isMember), idx + joinedList.length));
    }
  });

  // 仅对已加入的社群并发查询 CMTY/onlineCount（非成员禁止调 onlineCount）
  const memberItems = Array.from(joinedMap.values()).filter((item) => item.joined);
  if (memberItems.length > 0) {
    const counts = await Promise.allSettled(
      memberItems.map((item) => client.cmty.onlineCount(item.key)),
    );
    counts.forEach((res, idx) => {
      if (res.status === "fulfilled" && typeof res.value?.onlineCount === "number") {
        const target = memberItems[idx];
        const cur = joinedMap.get(target.key);
        if (cur) {
          joinedMap.set(target.key, { ...cur, online: Math.max(0, res.value.onlineCount) });
        }
      }
    });
  }

  return Array.from(joinedMap.values());
}

/**
 * 并行校准指定已加入社群的 MQTT 用户级在线人数（`cmty.onlineCount`）与第一页在线优先成员快照（`cmty.listMembers`）。
 * 严守 SDK 边界：绝不调用 `client.online.*` 或 `PRESENCE`。
 */
export async function syncCommunityMembersAndOnline(
  client: IMClient,
  communityId: string,
  options?: { keyword?: string; roleCode?: string; isOnline?: boolean; page?: number; pageSize?: number },
): Promise<{
  onlineCount?: number;
  total?: number;
  members?: CosmosMember[];
}> {
  const [onlineRes, membersRes] = await Promise.allSettled([
    client.cmty.onlineCount(communityId),
    client.cmty.listMembers({
      communityId,
      keyword: options?.keyword?.trim() || undefined,
      roleCode: options?.roleCode?.trim() || undefined,
      isOnline: options?.isOnline,
      page: options?.page ?? 1,
      pageSize: options?.pageSize ?? 50,
      sortBy: "onlineFirst",
    }),
  ]);

  const onlineCount =
    onlineRes.status === "fulfilled" && typeof onlineRes.value?.onlineCount === "number"
      ? Math.max(0, onlineRes.value.onlineCount)
      : undefined;

  if (membersRes.status !== "fulfilled") {
    return { onlineCount };
  }

  const rawMembers = membersRes.value.members ?? [];
  const profileMap = await resolveUserProfiles(
    client,
    rawMembers.map((m) => m.userId),
  );
  const members = rawMembers.map((m) =>
    mapCmtyMemberToCosmosMember(m, profileMap.get(m.userId)),
  );
  return {
    onlineCount,
    total: membersRes.value.total ?? rawMembers.length,
    members,
  };
}

export async function syncDmAndContacts(client: IMClient) {
  const [convRes, contactRes, reqRes, blockRes] = await Promise.allSettled([
    client.listConversations(),
    client.contact.getContactList({ page: 1, pageSize: 100 }),
    client.contact.listRequests(0, 1, 50, 0),
    client.contact.getBlockList(1, 100),
  ]);

  const peerMap = new Map<string, DmPeer>();
  const remarkedIds = new Set<string>();

  if (contactRes.status === "fulfilled") {
    for (const c of contactRes.value.contacts ?? []) {
      if (c.remark?.trim()) {
        remarkedIds.add(c.contactUserId);
      }
      const displayName = c.remark?.trim() || c.nickname?.trim() || c.contactUserId;
      peerMap.set(c.contactUserId, {
        id: c.contactUserId,
        name: displayName,
        avatar: Array.from(displayName.trim())[0] || "友",
        avatarUrl: c.avatar || undefined,
        color: pickAvatarColor(c.contactUserId),
        online: c.onlineStatus === 1,
        unread: 0,
        pinned: false,
        preview: "点击开始 1 对 1 私聊",
        time: formatShortTime(c.lastChatTime || c.createTime),
        msgs: [],
      });
    }
  }

  if (convRes.status === "fulfilled") {
    for (const conv of convRes.value.conversations ?? []) {
      // 仅保留 1v1 单聊会话（conversationType === 1 或非群/频道会话）
      if (conv.conversationType !== 0 && conv.conversationType !== 1) continue;
      const targetId = conv.targetId || conv.conversationId;
      const existing = peerMap.get(targetId);
      const displayName = existing?.name || conv.displayName || targetId;
      peerMap.set(targetId, {
        id: targetId,
        conversationId: conv.conversationId,
        name: displayName,
        avatar: existing?.avatar || Array.from(displayName.trim())[0] || "友",
        avatarUrl: existing?.avatarUrl,
        color: existing?.color || pickAvatarColor(targetId),
        online: existing?.online ?? false,
        unread: conv.unreadCount ?? 0,
        pinned: Boolean(conv.pin),
        preview: formatMessagePreview(conv.summary?.text || "", "zh") || existing?.preview || "新会话",
        time: formatShortTime(conv.updatedAtMs || conv.summary?.sentAt),
        msgs: existing?.msgs ?? [],
      });
    }
  }

  const friendRequests =
    reqRes.status === "fulfilled"
      ? (reqRes.value.requests ?? []).map((r) => ({
          id: r.requestId,
          requesterId: r.requesterId,
          name: r.requesterName || r.requesterId,
          note: r.message || "请求添加你为好友",
        }))
      : [];

  const blockedUsers =
    blockRes.status === "fulfilled"
      ? (blockRes.value.contacts ?? []).map((b) => ({
          userId: b.contactUserId,
          name: b.remark || b.nickname || b.contactUserId,
        }))
      : [];

  // 对缺失真实昵称或头像的联系人 / 好友申请 / 黑名单用户，批量走 batchPublicInfo 补齐资料
  const missingProfileIds = new Set<string>();
  for (const peer of peerMap.values()) {
    if (!remarkedIds.has(peer.id) && (!isRealNickname(peer.name, peer.id) || !peer.avatarUrl)) {
      missingProfileIds.add(peer.id);
    }
  }
  for (const req of friendRequests) {
    if (req.requesterId && !isRealNickname(req.name, req.requesterId)) {
      missingProfileIds.add(req.requesterId);
    }
  }
  for (const blocked of blockedUsers) {
    if (blocked.userId && !isRealNickname(blocked.name, blocked.userId)) {
      missingProfileIds.add(blocked.userId);
    }
  }

  if (missingProfileIds.size > 0) {
    const profileMap = await resolveUserProfiles(client, Array.from(missingProfileIds));
    for (const [id, peer] of peerMap.entries()) {
      const resolved = profileMap.get(id);
      if (!resolved) continue;
      const nextName =
        !remarkedIds.has(id) && isRealNickname(resolved.nickname, id)
          ? resolved.nickname.trim()
          : peer.name;
      const nextAvatarUrl = peer.avatarUrl || resolved.avatar;
      if (nextName !== peer.name || nextAvatarUrl !== peer.avatarUrl) {
        peerMap.set(id, {
          ...peer,
          name: nextName,
          avatar: Array.from(nextName.trim())[0] || peer.avatar,
          avatarUrl: nextAvatarUrl,
        });
      }
    }
    for (const req of friendRequests) {
      const resolved = profileMap.get(req.requesterId);
      if (resolved && isRealNickname(resolved.nickname, req.requesterId)) {
        req.name = resolved.nickname.trim();
      }
    }
    for (const blocked of blockedUsers) {
      const resolved = profileMap.get(blocked.userId);
      if (resolved && isRealNickname(resolved.nickname, blocked.userId)) {
        blocked.name = resolved.nickname.trim();
      }
    }
  }

  return {
    peers: Array.from(peerMap.values()),
    friendRequests,
    blockedUsers,
  };
}

type RawChannelMessageRow = Awaited<
  ReturnType<IMClient["cmch"]["getHistory"]>
>["messages"][number];

function compareChannelMessageOrder(
  a: { seq?: number; sentAtMs?: number },
  b: { seq?: number; sentAtMs?: number },
): number {
  const aSeq = a.seq ?? 0;
  const bSeq = b.seq ?? 0;
  if (aSeq > 0 && bSeq > 0) {
    return aSeq - bSeq;
  }
  const timeDiff = (a.sentAtMs ?? 0) - (b.sentAtMs ?? 0);
  if (timeDiff !== 0) return timeDiff;
  return aSeq - bSeq;
}

interface CachedChannelSnapshot {
  messages: ChannelMessage[];
  hasMore: boolean;
  maxSeq: number;
}

const CHANNEL_CACHE_MAX = 40;
const channelMsgCache = new Map<string, CachedChannelSnapshot>();

function setChannelSnapshotCache(channelId: string, snapshot: CachedChannelSnapshot) {
  if (!channelId) return;
  if (channelMsgCache.has(channelId)) {
    channelMsgCache.delete(channelId);
  }
  channelMsgCache.set(channelId, snapshot);
  if (channelMsgCache.size > CHANNEL_CACHE_MAX) {
    const oldest = channelMsgCache.keys().next().value;
    if (oldest) channelMsgCache.delete(oldest);
  }
}

function mapChannelRowsFast(
  client: IMClient,
  list: readonly RawChannelMessageRow[],
  currentUserId: string,
): { messages: ChannelMessage[]; missingProfileIds: string[] } {
  if (list.length === 0) return { messages: [], missingProfileIds: [] };
  const missingSet = new Set<string>();
  const messages = list
    .filter((m) => !m.deleted)
    .slice()
    .sort((a, b) =>
      compareChannelMessageOrder(
        { seq: a.conversationSeq, sentAtMs: a.sendTime },
        { seq: b.conversationSeq, sentAtMs: b.sendTime },
      ),
    )
    .map((m) => {
      const cached = m.from ? client.user.getCachedProfile(m.from) : undefined;
      if (m.from && !cached?.nickname) {
        missingSet.add(m.from);
      }
      const authorName =
        m.nick?.trim() ||
        cached?.nickname?.trim() ||
        (m.from === currentUserId ? "我" : m.from);
      // 频道图片已改为标准 IMAGE 消息，历史/补洞必须还原图片元数据，否则只剩“[图片]”文本。
      const imgMeta = m.recalled ? {} : extractImagePayload(m.payload);
      const replyMeta = m.recalled ? {} : extractReplyFromPayload(m.payload);
      return {
        id: m.serverMsgId || m.clientMsgId || `cm_${m.conversationSeq}`,
        serverMsgId: m.serverMsgId,
        seq: m.conversationSeq,
        sentAtMs: m.sendTime || undefined,
        authorId: m.from,
        author: authorName,
        avatar: Array.from(authorName.trim())[0] || "M",
        avatarUrl: cached?.avatar || undefined,
        color: pickAvatarColor(m.from || authorName),
        role: "",
        time: formatShortTime(m.sendTime),
        text: m.recalled ? "消息已撤回" : imgMeta.imageUrl ? "[图片]" : extractPayloadText(m.payload),
        ...(replyMeta.quote ? { quote: replyMeta.quote } : {}),
        ...(replyMeta.replyToId ? { replyToId: replyMeta.replyToId } : {}),
        ...imgMeta,
        ...(imgMeta.imageUrl ? { isImage: true } : {}),
        recalled: Boolean(m.recalled),
      };
    });
  return { messages, missingProfileIds: Array.from(missingSet) };
}

export async function syncChannelHistory(
  client: IMClient,
  channelId: string,
  currentUserId: string,
  beforeSeq?: number,
): Promise<{ messages: ChannelMessage[]; hasMore: boolean; missingProfileIds?: string[] }> {
  // enterChannel 与 getHistory 并行执行，消除串行 RTT 等待
  if (!beforeSeq) {
    void client.cmch.enterChannel(channelId).catch(() => {});
  }
  const history = await client.cmch.getHistory(channelId, {
    size: 40,
    ...(beforeSeq && beforeSeq > 0 ? { beforeSeq } : {}),
  });
  const list = history?.messages ?? [];
  const { messages, missingProfileIds } = mapChannelRowsFast(client, list, currentUserId);
  return {
    messages,
    hasMore: Boolean(history?.hasMore ?? list.length >= 40),
    missingProfileIds,
  };
}

export async function pullChannelUpdates(
  client: IMClient,
  channelId: string,
  afterSeq: number,
  currentUserId: string,
): Promise<{ messages: ChannelMessage[]; maxSeq: number; missingProfileIds?: string[] }> {
  if (afterSeq <= 0) {
    const { messages, missingProfileIds } = await syncChannelHistory(client, channelId, currentUserId);
    const maxSeq = messages.reduce((acc, m) => Math.max(acc, m.seq ?? 0), 0);
    return { messages, maxSeq, missingProfileIds };
  }
  const collected: RawChannelMessageRow[] = [];
  let cursor = afterSeq;
  for (let pageIdx = 0; pageIdx < 4; pageIdx += 1) {
    const page = await client.cmch.pull(channelId, cursor, 50);
    const rows = page?.messages ?? [];
    if (rows.length > 0) collected.push(...rows);
    const nextCursor = Math.max(cursor, page?.maxConvSeq ?? 0);
    if (!page?.hasMore || nextCursor <= cursor) {
      cursor = nextCursor;
      break;
    }
    cursor = nextCursor;
  }
  const { messages, missingProfileIds } = mapChannelRowsFast(client, collected, currentUserId);
  return { messages, maxSeq: cursor, missingProfileIds };
}

export async function syncForumArticles(
  client: IMClient,
  channelId: string,
  channelName?: string,
): Promise<ForumPost[]> {
  const page = await client.cmch.listArticles(channelId, { limit: 30 });
  const items = page?.items ?? [];
  const nameMap = await resolveUserNames(
    client,
    items.map((i) => i.authorId).filter(Boolean),
  );
  return items.map((item) => {
    const rawTags = (item.tags ?? []).map((t) => t.trim()).filter(Boolean);
    const authorName = nameMap.get(item.authorId) || item.authorId;
    return {
      id: item.articleId,
      channelId: item.channelId || channelId,
      channelName,
      version: item.version,
      contentVersion: item.contentVersion,
      tag: rawTags[0] || channelName || "干货帖",
      tags: rawTags,
      author: authorName,
      authorId: item.authorId,
      time: formatShortTime(item.createdAt),
      pinned: Boolean(item.pinned),
      essence: Boolean(item.featured),
      locked: Boolean(item.moderatorClosed || item.authorClosed),
      previewable: Boolean(item.previewable),
      previewApproved: Boolean(item.previewApproved),
      likes: item.reactionCount ?? 0,
      commentCount: item.commentCount ?? 0,
      reactedByMe: Boolean(item.reactedByMe),
      bookmarkedByMe: Boolean(item.bookmarkedByMe),
      title: item.title,
      aiSummary: item.excerpt || "点击查看完整正文与讨论。",
      body: item.excerpt || "",
      comments: [],
    };
  });
}

/** 并行探测社群下所有文字频道是否已开通频道帖，并聚合全部帖子频道的内容。 */
export async function syncAllCommunityArticles(
  client: IMClient,
  channels: CosmosChannel[],
): Promise<{
  posts: ForumPost[];
  articleChannelCounts: Map<string, number>;
}> {
  const textChannels = channels.filter((c) => c.channelType !== "voice");
  const results = await Promise.allSettled(
    textChannels.map(async (ch) => {
      const page = await client.cmch.listArticles(ch.id, { limit: 30 });
      return { ch, items: page?.items ?? [] };
    }),
  );

  const articleChannelCounts = new Map<string, number>();
  const rawEntries: Array<{
    ch: CosmosChannel;
    item: Awaited<ReturnType<IMClient["cmch"]["listArticles"]>>["items"][number];
  }> = [];

  for (const res of results) {
    if (res.status !== "fulfilled") continue;
    const { ch, items } = res.value;
    articleChannelCounts.set(ch.id, items.length);
    for (const item of items) {
      rawEntries.push({ ch, item });
    }
  }

  const authorIds = rawEntries.map((e) => e.item.authorId).filter(Boolean);
  const nameMap = await resolveUserNames(client, authorIds);

  const posts: ForumPost[] = rawEntries
    .slice()
    .sort((a, b) => {
      const pinDiff = Number(Boolean(b.item.pinned)) - Number(Boolean(a.item.pinned));
      if (pinDiff !== 0) return pinDiff;
      return (b.item.createdAt ?? 0) - (a.item.createdAt ?? 0);
    })
    .map(({ ch, item }) => {
      const rawTags = (item.tags ?? []).map((t) => t.trim()).filter(Boolean);
      const authorName = nameMap.get(item.authorId) || item.authorId;
      return {
        id: item.articleId,
        channelId: item.channelId || ch.id,
        channelName: ch.name,
        version: item.version,
        contentVersion: item.contentVersion,
        tag: rawTags[0] || ch.name || "干货帖",
        tags: rawTags,
        author: authorName,
        authorId: item.authorId,
        time: formatShortTime(item.createdAt),
        pinned: Boolean(item.pinned),
        essence: Boolean(item.featured),
        locked: Boolean(item.moderatorClosed || item.authorClosed),
        previewable: Boolean(item.previewable),
        previewApproved: Boolean(item.previewApproved),
        likes: item.reactionCount ?? 0,
        commentCount: item.commentCount ?? 0,
        reactedByMe: Boolean(item.reactedByMe),
        bookmarkedByMe: Boolean(item.bookmarkedByMe),
        title: item.title,
        aiSummary: item.excerpt || "点击查看完整正文与讨论。",
        body: item.excerpt || "",
        comments: [],
      };
    });

  return { posts, articleChannelCounts };
}

/** 挂载在 MistoShell 中：登录后自动全量拉取真实后端数据，并监听实时消息与通话推送。 */
export function useMistoSdkSync() {
  const { client, user } = useMistoSdk();
  const currentUserId = user?.userId ?? "";
  const userRef = useRef(user);
  userRef.current = user;
  const notif = useAtomValue(notifPrefsAtom);
  const locale = useAtomValue(localeAtom);
  const [spaceTab, setSpaceTab] = useAtom(activeSpaceTabAtom);
  const [drawer, setDrawer] = useAtom(drawerAtom);
  const [hubOpen, setHubOpen] = useAtom(hubOpenAtom);
  const [activeDmPeerId, setActiveDmPeerId] = useAtom(activeDmPeerIdAtom);

  const [activeCosmosKey, setActiveCosmosKey] = useAtom(activeCosmosKeyAtom);
  const [activeChannelId, setActiveChannelId] = useAtom(activeChannelIdAtom);
  const [cosmosList, setCosmosList] = useAtom(cosmosListAtom);
  const [channels, setChannels] = useAtom(channelsAtom);
  const [coldStart, setColdStart] = useAtom(coldStartModeAtom);
  const [pendingDeepLinkCosmos, setPendingDeepLinkCosmos] = useAtom(pendingDeepLinkCosmosAtom);
  const setCosmosInitialAttemptUser = useSetAtom(cosmosInitialAttemptUserAtom);
  const [cosmosViewHydratedUser, setCosmosViewHydratedUser] = useAtom(cosmosViewHydratedUserAtom);
  const setPersona = useSetAtom(personaAtom);
  const setRoles = useSetAtom(rolesAtom);
  const setGroups = useSetAtom(channelGroupsAtom);
  const [channelMessages, setChannelMessages] = useAtom(channelMessagesAtom);
  const setChannelMessagesOwnerId = useSetAtom(channelMessagesOwnerIdAtom);
  const [channelHasMore, setChannelHasMore] = useAtom(channelHasMoreHistoryAtom);
  const setForumPosts = useSetAtom(forumPostsAtom);
  const setMembers = useSetAtom(cosmosMembersAtom);
  const setJoinRequests = useSetAtom(joinRequestsAtom);
  const [dmPeers, setDmPeers] = useAtom(dmPeersAtom);
  const setFriendRequests = useSetAtom(friendRequestsAtom);
  const setBlockedUsers = useSetAtom(blockedUsersAtom);
  const setProfile = useSetAtom(profileInfoAtom);
  const [activeCall, setActiveCall] = useAtom(activeCallAtom);
  const setIncomingAlerts = useSetAtom(incomingAlertsAtom);
  const setSystemNotifs = useSetAtom(systemNotificationsAtom);
  const setSystemNotifUnread = useSetAtom(systemNotifUnreadAtom);
  const setSyncing = useSetAtom(sdkSyncingAtom);
  const setToast = useSetAtom(toastAtom);

  const drawerRef = useRef(drawer);
  drawerRef.current = drawer;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const hubOpenRef = useRef(hubOpen);
  hubOpenRef.current = hubOpen;
  const activeDmPeerIdRef = useRef(activeDmPeerId);
  activeDmPeerIdRef.current = activeDmPeerId;
  const activeCosmosKeyRef = useRef(activeCosmosKey);
  activeCosmosKeyRef.current = activeCosmosKey;
  const activeChannelIdRef = useRef(activeChannelId);
  activeChannelIdRef.current = activeChannelId;
  const spaceTabRef = useRef(spaceTab);
  spaceTabRef.current = spaceTab;
  const pendingDeepLinkCosmosRef = useRef(pendingDeepLinkCosmos);
  pendingDeepLinkCosmosRef.current = pendingDeepLinkCosmos;
  const notifRef = useRef(notif);
  notifRef.current = notif;
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const cosmosSyncedRef = useRef(false);
  const dmPeersRef = useRef(dmPeers);
  dmPeersRef.current = dmPeers;
  const activeCallRef = useRef(activeCall);
  activeCallRef.current = activeCall;
  const lastSoundAtRef = useRef(0);

  // 1. 登录就绪后同步宇宙列表、私聊会话、联系人、好友申请、黑名单与用户资料；退出时清空所有状态
  useEffect(() => {
    if (!client || !currentUserId) {
      setCosmosList([]);
      setActiveCosmosKey("");
      setGroups([]);
      setChannels([]);
      setActiveChannelId("");
      setChannelMessages([]);
      setChannelMessagesOwnerId("");
      setForumPosts([]);
      setMembers([]);
      setJoinRequests([]);
      setDmPeers([]);
      setFriendRequests([]);
      setBlockedUsers([]);
      setProfile({ name: "", bio: "", avatar: "", sex: 0, region: "" });
      setActiveCall(null);
      setIncomingAlerts([]);
      setSystemNotifs([]);
      setSystemNotifUnread(0);
      setCosmosInitialAttemptUser("");
      setCosmosViewHydratedUser("");
      cosmosSyncedRef.current = false;
      channelMsgCache.clear();
      return;
    }
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    cosmosSyncedRef.current = false;
    setSyncing(true);
    const snapshotUser = userRef.current;
    setProfile({
      name: snapshotUser?.nickname || currentUserId,
      bio: snapshotUser?.signature ?? "",
      avatar: snapshotUser?.avatar ?? "",
      sex: typeof snapshotUser?.sex === "number" ? snapshotUser.sex : 0,
      region: snapshotUser?.region ?? "",
    });

    const initialDeepLink = pendingDeepLinkCosmosRef.current || readCosmosQueryFromLocation();
    const initialPersisted = readLastShellView(currentUserId);
    if (!initialDeepLink) {
      // 首屏网络异常需要降级释放骨架图时，先行对齐上次停留的主页/社群壳态（无记录默认主页；此时尚未开启回写，不会污染存储）
      setHubOpen(initialPersisted ? initialPersisted.hubOpen : true);
    }

    const applyCosmosResult = (cosmos: CosmosItem[]) => {
      cosmosSyncedRef.current = true;
      const deepLinkKey = pendingDeepLinkCosmosRef.current || readCosmosQueryFromLocation();
      const persisted = readLastShellView(currentUserId);
      const resolved = resolveInitialShellView({
        cosmos,
        persisted,
        deepLinkCosmosKey: deepLinkKey,
        enablePublicVoice: featureFlags.enablePublicVoice,
      });
      setCosmosList(cosmos);
      setColdStart(resolved.coldStart);
      setHubOpen(resolved.hubOpen);
      setActiveCosmosKey(resolved.cosmosKey);
      setSpaceTab(resolved.spaceTab);
      setActiveChannelId(resolved.channelId);
      if (deepLinkKey) {
        setPendingDeepLinkCosmos("");
      }
      setCosmosViewHydratedUser(currentUserId);
      setCosmosInitialAttemptUser(currentUserId);
    };

    const scheduleCosmosRecovery = (attempt: number) => {
      if (cancelled || attempt > 2) return;
      const waitMs = attempt === 1 ? 1800 : 4200;
      retryTimer = setTimeout(() => {
        if (cancelled) return;
        void syncCosmosList(client)
          .then((cosmos) => {
            if (cancelled) return;
            applyCosmosResult(cosmos);
          })
          .catch((err) => {
            if (cancelled) return;
            if (attempt >= 2) {
              setToast(
                err instanceof Error
                  ? `社群列表同步失败：${err.message}`
                  : "社群列表同步超时，请刷新重试",
              );
            } else {
              scheduleCosmosRecovery(attempt + 1);
            }
          });
      }, waitMs);
    };

    // 社群列表与私聊/联系人并发同步，但一旦社群列表结果落地立即释放壳体骨架图，不被慢速会话同步阻塞首屏
    void syncCosmosList(client)
      .then((cosmos) => {
        if (cancelled) return;
        applyCosmosResult(cosmos);
      })
      .catch(() => {
        if (cancelled) return;
        setToast("网络较慢，正在重试同步社群列表…");
        scheduleCosmosRecovery(1);
      })
      .finally(() => {
        if (!cancelled) {
          setSyncing(false);
          setCosmosInitialAttemptUser(currentUserId);
        }
      });

    void syncDmAndContacts(client)
      .then((social) => {
        if (cancelled) return;
        setDmPeers(social.peers);
        setFriendRequests(social.friendRequests);
        setBlockedUsers(social.blockedUsers);

        // 登录后批量校准好友与私聊对象的实时在线状态
        const peerIds = social.peers.map((p) => p.id).filter(Boolean).slice(0, 100);
        if (peerIds.length > 0) {
          void client.online
            .batchCheckOnlineStatus(peerIds)
            .then((statuses) => {
              if (cancelled || !Array.isArray(statuses) || statuses.length === 0) return;
              const statusMap = new Map<string, boolean>();
              for (const item of statuses) {
                if (item?.userId) {
                  statusMap.set(item.userId, Boolean(item.isOnline));
                }
              }
              if (statusMap.size === 0) return;
              setDmPeers((prev) =>
                prev.map((p) =>
                  statusMap.has(p.id) ? { ...p, online: Boolean(statusMap.get(p.id)) } : p,
                ),
              );
            })
            .catch(() => {
              /* 批量在线校准失败时保留联系人列表初始状态 */
            });
        }
      })
      .catch(() => {
        /* 联系人与单聊会话后台同步失败不阻塞社群主界面 */
      });

    return () => {
      cancelled = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
    };
  }, [
    client,
    currentUserId,
    setActiveChannelId,
    setActiveCosmosKey,
    setBlockedUsers,
    setColdStart,
    setCosmosInitialAttemptUser,
    setCosmosList,
    setCosmosViewHydratedUser,
    setDmPeers,
    setFriendRequests,
    setHubOpen,
    setPendingDeepLinkCosmos,
    setProfile,
    setSpaceTab,
    setSyncing,
    setToast,
  ]);

  // 社群列表水合完成后，实时持久化用户当前停留位置（主页 / 社群 / 页签 / 频道），刷新后精准还原
  useEffect(() => {
    if (!currentUserId || cosmosViewHydratedUser !== currentUserId) return;
    if (coldStart) {
      clearLastShellView(currentUserId);
      return;
    }
    writeLastShellView(currentUserId, {
      hubOpen,
      cosmosKey: activeCosmosKey,
      spaceTab,
      channelId: activeChannelId,
    });
  }, [
    currentUserId,
    cosmosViewHydratedUser,
    coldStart,
    hubOpen,
    activeCosmosKey,
    spaceTab,
    activeChannelId,
  ]);

  // 1b. 当前用户资料变更（本地编辑、远端 profileChanged 推送或首屏 getProfile 回填）即时同步到全站缓存与展示
  useEffect(() => {
    if (!currentUserId) return;
    const trimmedName = user?.nickname?.trim() || "";
    const trimmedAvatar = user?.avatar?.trim() || "";
    setProfile((prev) => ({
      name: trimmedName || prev.name || currentUserId,
      bio: user?.signature !== undefined ? user.signature : prev.bio,
      avatar: user?.avatar !== undefined ? trimmedAvatar : prev.avatar,
      sex: typeof user?.sex === "number" ? user.sex : prev.sex,
      region: user?.region !== undefined ? user.region : prev.region,
    }));
    if (!trimmedName && user?.avatar === undefined) return;
    setMembers((prev) =>
      prev.map((m) => {
        if (!isSelfUserId(m.id, currentUserId)) return m;
        const displayName = trimmedName || m.name;
        return {
          ...m,
          name: displayName,
          avatar: Array.from(displayName)[0] || m.avatar,
          avatarUrl: user?.avatar !== undefined ? trimmedAvatar || undefined : m.avatarUrl,
        };
      }),
    );
    const patchSelfMsg = (m: ChannelMessage): ChannelMessage => {
      if (!isSelfUserId(m.authorId, currentUserId)) return m;
      const displayName = trimmedName || m.author;
      return {
        ...m,
        author: displayName,
        avatar: Array.from(displayName)[0] || m.avatar,
        avatarUrl: user?.avatar !== undefined ? trimmedAvatar || undefined : m.avatarUrl,
      };
    };
    setChannelMessages((prev) => prev.map(patchSelfMsg));
    for (const [chKey, snap] of channelMsgCache.entries()) {
      if (snap.messages.some((m) => isSelfUserId(m.authorId, currentUserId))) {
        channelMsgCache.set(chKey, {
          ...snap,
          messages: snap.messages.map(patchSelfMsg),
        });
      }
    }
    if (trimmedName) {
      setForumPosts((prev) =>
        prev.map((p) => (isSelfUserId(p.authorId, currentUserId) ? { ...p, author: trimmedName } : p)),
      );
    }
  }, [
    currentUserId,
    user?.nickname,
    user?.avatar,
    user?.signature,
    user?.sex,
    user?.region,
    setProfile,
    setMembers,
    setChannelMessages,
    setForumPosts,
  ]);

  // 2. 切换社群时立即清空上一社群频道消息缓存，再同步新社群分组、频道、私有授权、成员、角色、入群申请与干货帖
  useEffect(() => {
    if (!client || !currentUserId || !activeCosmosKey) return;
    let cancelled = false;
    let presenceRecalibrateTimer: ReturnType<typeof setTimeout> | null = null;
    setChannelMessages([]);
    setChannelMessagesOwnerId("");
    setChannelHasMore(false);
    setMembers([]);
    setForumPosts([]);
    setJoinRequests([]);

    void (async () => {
      try {
        const [
          infoRes,
          onlineRes,
          groupsRes,
          cmchChannelsRes,
          cmtyChannelsRes,
          channelUnreadsRes,
          membersRes,
          rolesRes,
          myRolesRes,
          joinsRes,
        ] = await Promise.allSettled([
          client.cmty.info(activeCosmosKey),
          client.cmty.onlineCount(activeCosmosKey),
          client.cmch.listGroups(activeCosmosKey),
          client.cmch.listChannels(activeCosmosKey),
          client.cmty.listChannels({ communityId: activeCosmosKey, page: 1, pageSize: 100 }),
          client.cmty.channelUnreads(activeCosmosKey),
          client.cmty.listMembers({
            communityId: activeCosmosKey,
            page: 1,
            pageSize: 50,
            sortBy: "onlineFirst",
          }),
          client.cmty.listRoles(activeCosmosKey),
          client.cmty.getRoles(activeCosmosKey, currentUserId),
          client.cmty.listJoins(activeCosmosKey, { page: 1, pageSize: 20 }),
        ]);
        if (cancelled) return;

        // 用真实 cmty.info 与 cmty.onlineCount 回填头像、封面、简介、在线人数
        const infoData = infoRes.status === "fulfilled" ? infoRes.value : null;
        const realOnline =
          onlineRes.status === "fulfilled" ? onlineRes.value?.onlineCount : undefined;
        if (infoData || realOnline !== undefined) {
          setCosmosList((prev) =>
            prev.map((c) => {
              if (c.key !== activeCosmosKey) return c;
              return {
                ...c,
                ownerId: infoData?.ownerId || c.ownerId,
                avatarUrl: infoData?.communityAvatar?.trim() || c.avatarUrl,
                bannerUrl: infoData?.appearance?.banner?.trim() || c.bannerUrl,
                themeColor: infoData?.appearance?.themeColor?.trim() || c.themeColor,
                desc: infoData?.description?.trim() || c.desc,
                members: infoData?.memberCount ?? c.members,
                online: realOnline ?? c.online,
                cat: infoData?.topicCategory?.name?.trim() || c.cat,
                accessRule: infoData?.accessRule ?? c.accessRule,
              };
            }),
          );
        }

        let mappedGroups: Array<{ id: string; name: string }> =
          groupsRes.status === "fulfilled" && groupsRes.value.length > 0
            ? [...groupsRes.value]
                .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
                .map((g) => ({ id: g.groupId, name: g.groupName }))
            : [];

        if (mappedGroups.length === 0) {
          try {
            const cats = await client.cmty.listCategories(activeCosmosKey);
            if (cats && cats.length > 0) {
              mappedGroups = [...cats]
                .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
                .map((c) => ({ id: c.categoryId, name: c.categoryName }));
            }
          } catch {
            /* 无分类时保持空分组列表 */
          }
        }

        // 合并 cmch.listChannels（含 isPrivate）与 cmty.listChannels（含准确 categoryId）
        const cmchMap = new Map<
          string,
          {
            channelId: string;
            groupId?: string;
            channelName: string;
            description?: string;
            channelType?: number;
            isPrivate?: boolean;
            muteAll?: boolean;
          }
        >();
        if (cmchChannelsRes.status === "fulfilled") {
          for (const ch of cmchChannelsRes.value) {
            cmchMap.set(ch.channelId, ch);
          }
        }

        const mergedChannels = new Map<
          string,
          {
            channelId: string;
            groupId: string;
            channelName: string;
            description?: string;
            channelType: "text" | "voice";
            isPrivate: boolean;
            muteAll: boolean;
          }
        >();

        if (cmtyChannelsRes.status === "fulfilled") {
          for (const ch of cmtyChannelsRes.value.channels ?? []) {
            const extra = cmchMap.get(ch.channelId);
            mergedChannels.set(ch.channelId, {
              channelId: ch.channelId,
              groupId: extra?.groupId || ch.categoryId || "",
              channelName: ch.channelName || extra?.channelName || "",
              description: ch.description || extra?.description || undefined,
              channelType: Number(ch.channelType ?? extra?.channelType) === 1 ? "voice" : "text",
              isPrivate: Boolean(extra?.isPrivate),
              muteAll: Boolean(ch.muteAll ?? extra?.muteAll),
            });
          }
        }
        for (const [id, ch] of cmchMap.entries()) {
          if (!mergedChannels.has(id)) {
            mergedChannels.set(id, {
              channelId: ch.channelId,
              groupId: ch.groupId || "",
              channelName: ch.channelName,
              description: ch.description || undefined,
              channelType: Number(ch.channelType) === 1 ? "voice" : "text",
              isPrivate: Boolean(ch.isPrivate),
              muteAll: Boolean(ch.muteAll),
            });
          }
        }

        const rawChannels = Array.from(mergedChannels.values());
        const groupIdSet = new Set(mappedGroups.map((g) => g.id));
        const fallbackGroupId = mappedGroups[0]?.id ?? "";
        setGroups(mappedGroups);

        const storedUnread = readChannelUnreadMap(currentUserId);
        const serverUnreadMap = new Map<string, number>();
        if (channelUnreadsRes.status === "fulfilled" && Array.isArray(channelUnreadsRes.value)) {
          for (const item of channelUnreadsRes.value) {
            if (item?.channelId) {
              const count = Math.max(0, Number(item.unreadCount ?? 0));
              serverUnreadMap.set(item.channelId, count);
              updateStoredChannelUnread(currentUserId, item.channelId, count);
            }
          }
        }
        const voiceChannelIds = rawChannels
          .filter((ch) => ch.channelType === "voice")
          .map((ch) => ch.channelId);
        const voiceSummaryMap = new Map<
          string,
          { onlineCount: number; activeUserIds: string[] }
        >();
        if (voiceChannelIds.length > 0) {
          try {
            const summaries = await client.rtc.batchRoomSummary(voiceChannelIds.slice(0, 100));
            for (const s of summaries ?? []) {
              const key = s.bizId || s.roomId;
              if (key) {
                voiceSummaryMap.set(key, {
                  onlineCount: Math.max(0, Number(s.onlineCount ?? 0)),
                  activeUserIds: s.activeUserIds ?? [],
                });
              }
              if (s.roomId && s.roomId !== key) {
                voiceSummaryMap.set(s.roomId, {
                  onlineCount: Math.max(0, Number(s.onlineCount ?? 0)),
                  activeUserIds: s.activeUserIds ?? [],
                });
              }
            }
          } catch {
            /* 语音房大厅摘要不可用时降级为空 */
          }
        }
        const mappedChannels: CosmosChannel[] = await Promise.all(
          rawChannels.map(async (ch) => {
            let access: CosmosChannel["access"] = [];
            if (ch.isPrivate) {
              try {
                const acl = await client.cmch.accessList(ch.channelId);
                access = acl.map((item) => ({
                  type: String(item.subjectType).toLowerCase().includes("role") ? "role" : "user",
                  id: item.subjectId,
                }));
              } catch {
                access = [];
              }
            }
            const initialUnread = serverUnreadMap.has(ch.channelId)
              ? (serverUnreadMap.get(ch.channelId) ?? 0)
              : (storedUnread[ch.channelId] ?? 0);
            const voiceSummary = voiceSummaryMap.get(ch.channelId);
            return {
              id: ch.channelId,
              groupId: ch.groupId && groupIdSet.has(ch.groupId) ? ch.groupId : fallbackGroupId,
              name: ch.channelName,
              description: ch.description,
              channelType: ch.channelType,
              isPrivate: ch.isPrivate,
              speakMode: ch.muteAll ? "admin_only" : "all",
              unread: initialUnread,
              ...(voiceSummary
                ? {
                    voiceOnlineCount: voiceSummary.onlineCount,
                    voiceActiveUserIds: voiceSummary.activeUserIds,
                  }
                : {}),
              access,
            };
          }),
        );
        if (cancelled) return;

        setChannels(mappedChannels);
        // 默认频道优先公开文字频道，避免新成员（尤其是邀请码入群）一进来就停在语音频道
        const firstChId = pickInitialChannelId(mappedChannels);
        setActiveChannelId((prev) =>
          mappedChannels.some((c) => c.id === prev) ? prev : firstChId,
        );

        if (membersRes.status === "fulfilled") {
          const rawMembers = membersRes.value.members ?? [];
          const profileMap = await resolveUserProfiles(
            client,
            rawMembers.map((m) => m.userId),
          );
          if (!cancelled) {
            setMembers(
              rawMembers.map((m) => mapCmtyMemberToCosmosMember(m, profileMap.get(m.userId))),
            );
          }
        } else {
          setMembers([]);
        }

        if (rolesRes.status === "fulfilled" && rolesRes.value.length > 0) {
          const mappedRoles: CosmosRole[] = [...rolesRes.value]
            .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
            .map((r) => {
              const normalized = mapRoleCode(r.roleCode);
              const template = DEFAULT_ROLES.find((d) => d.code === normalized);
              const isBuiltIn =
                r.roleCode === "cmty_owner" ||
                r.roleCode === "cmty_admin" ||
                r.roleCode === "cmty_member";
              return {
                code: isBuiltIn ? normalized : r.roleCode,
                serverCode: r.roleCode,
                name: r.roleName || template?.name || r.roleCode,
                priority: r.priority ?? template?.priority ?? 10,
                locked: normalized === "owner",
                isSystem: Boolean(r.isSystem || isBuiltIn),
                permissions: template?.permissions ?? [],
              };
            });
          setRoles(mappedRoles);
        } else {
          setRoles([...DEFAULT_ROLES]);
        }

        const serverOwnerId =
          infoRes.status === "fulfilled" ? infoRes.value?.ownerId : undefined;
        const currentCosmos = cosmosList.find((c) => c.key === activeCosmosKey);
        const ownerId = serverOwnerId || currentCosmos?.ownerId;
        const myRoleCodes: string[] = [];
        if (myRolesRes.status === "fulfilled") {
          for (const r of myRolesRes.value) {
            if (r.code) myRoleCodes.push(r.code);
          }
        }
        let meMemberRoleEnum: number | undefined;
        if (membersRes.status === "fulfilled") {
          const meInMembers = (membersRes.value.members ?? []).find(
            (m) => m.userId === currentUserId,
          );
          if (meInMembers) {
            meMemberRoleEnum = meInMembers.role;
            for (const r of meInMembers.roles ?? []) {
              if (r.code) myRoleCodes.push(r.code);
            }
            for (const c of meInMembers.roleCodes ?? []) {
              if (c) myRoleCodes.push(c);
            }
          }
        }
        const resolvedRoles = myRoleCodes.map((c) => mapRoleCode(c));
        if (
          (ownerId && ownerId === currentUserId) ||
          meMemberRoleEnum === 2 ||
          resolvedRoles.includes("owner")
        ) {
          setPersona("owner");
        } else if (meMemberRoleEnum === 1 || resolvedRoles.includes("admin")) {
          setPersona("admin");
        } else {
          setPersona("member");
        }

        if (joinsRes.status === "fulfilled") {
          const rawJoins = joinsRes.value.records ?? [];
          const joinNameMap = await resolveUserNames(
            client,
            rawJoins.filter((r) => !r.nickname?.trim()).map((r) => r.userId),
          );
          if (!cancelled) {
            setJoinRequests(
              rawJoins.map((r) => ({
                id: String(r.requestId),
                numericRequestId: r.requestId,
                name: r.nickname?.trim() || joinNameMap.get(r.userId) || r.userId,
                cosmosName: currentCosmos?.name || activeCosmosKey,
                note: r.requestMessage || "申请加入当前社群",
                time: formatShortTime(r.requestTime),
              })),
            );
          }
        } else {
          setJoinRequests([]);
        }

        if (mappedChannels.length > 0) {
          try {
            const { posts, articleChannelCounts } = await syncAllCommunityArticles(
              client,
              mappedChannels,
            );
            if (!cancelled) {
              setForumPosts(posts);
              if (articleChannelCounts.size > 0) {
                setChannels((prev) =>
                  prev.map((ch) =>
                    articleChannelCounts.has(ch.id)
                      ? {
                          ...ch,
                          articleEnabled: true,
                          articleCount: articleChannelCounts.get(ch.id) ?? 0,
                        }
                      : ch,
                  ),
                );
              }
            }
          } catch {
            if (!cancelled) setForumPosts([]);
          }
        } else {
          setForumPosts([]);
        }
        // 刚完成 smartLogin 上线瞬间，服务端 CmtyOnlineRoster 异步写 Redis 且带 5s L1 countCache，
        // 首次 onlineCount 可能读到落库前的 0；此处仅在首读为 0 时做一次 5.3s 单次延迟边界复核（零轮询）。
        const meOnlineInSnapshot =
          membersRes.status === "fulfilled" &&
          (membersRes.value.members ?? []).some((m) => m.userId === currentUserId && m.isOnline);
        if ((realOnline === undefined || realOnline === 0) && !meOnlineInSnapshot) {
          const targetKey = activeCosmosKey;
          presenceRecalibrateTimer = setTimeout(() => {
            if (cancelled) return;
            void syncCommunityMembersAndOnline(client, targetKey)
              .then((snap) => {
                if (cancelled) return;
                if (snap.members) setMembers(snap.members);
                if (snap.onlineCount !== undefined || snap.total !== undefined) {
                  setCosmosList((prev) =>
                    prev.map((c) =>
                      c.key === targetKey
                        ? {
                            ...c,
                            ...(snap.onlineCount !== undefined ? { online: snap.onlineCount } : {}),
                            ...(snap.total !== undefined ? { members: snap.total } : {}),
                          }
                        : c,
                    ),
                  );
                }
              })
              .catch(() => {});
          }, 5300);
        }
      } catch {
        /* 单个宇宙子接口失败时不阻断页面 */
      }
    })();

    return () => {
      cancelled = true;
      if (presenceRecalibrateTimer !== null) clearTimeout(presenceRecalibrateTimer);
    };
  }, [
    client,
    currentUserId,
    activeCosmosKey,
    setActiveChannelId,
    setChannels,
    setForumPosts,
    setGroups,
    setJoinRequests,
    setMembers,
    setPersona,
    setRoles,
  ]);

  const latestChannelSeqRef = useRef(0);
  // 记录当前 channelMessages 实际归属的频道 ID，防止切换频道瞬间把上一个频道的消息错写入新频道缓存
  const loadedChannelIdRef = useRef<string>("");

  // 进入“频道”标签页查看当前频道时，清空该频道本地未读红点并持久化
  useEffect(() => {
    if (!currentUserId || !activeChannelId || spaceTab !== "channel") return;
    const isVoice = channelsRef.current.some(
      (ch) => ch.id === activeChannelId && ch.channelType === "voice",
    );
    updateStoredChannelUnread(currentUserId, activeChannelId, 0);
    setChannels((prev) =>
      prev.map((ch) => (ch.id === activeChannelId && ch.unread ? { ...ch, unread: 0 } : ch)),
    );
    if (client && !isVoice) {
      const seq =
        loadedChannelIdRef.current === activeChannelId ? latestChannelSeqRef.current : 0;
      void client.cmch.markRead(activeChannelId, seq > 0 ? seq : undefined).catch(() => {});
    }
  }, [client, currentUserId, activeChannelId, spaceTab, setChannels]);

  // 仅当 channelMessages 确实属于当前 activeChannelId 时，才同步写入内存缓存，杜绝跨频道缓存污染
  useEffect(() => {
    if (!activeChannelId || loadedChannelIdRef.current !== activeChannelId) return;
    if (channelMessages.length === 0) return;
    const maxSeq = channelMessages.reduce((acc, m) => Math.max(acc, m.seq ?? 0), 0);
    setChannelSnapshotCache(activeChannelId, {
      messages: channelMessages,
      hasMore: channelHasMore,
      maxSeq,
    });
  }, [activeChannelId, channelMessages, channelHasMore]);

  // 3. 切换频道时优先 0ms 命中本地缓存，再并行 enterChannel + 增量 pull/首屏 getHistory，最后异步补齐头像昵称
  useEffect(() => {
    if (!client || !currentUserId || !activeChannelId) return;
    let cancelled = false;
    const cached = channelMsgCache.get(activeChannelId);

    if (spaceTabRef.current === "channel") {
      updateStoredChannelUnread(currentUserId, activeChannelId, 0);
      setChannels((prev) =>
        prev.map((ch) => (ch.id === activeChannelId && ch.unread ? { ...ch, unread: 0 } : ch)),
      );
    }

    const backfillProfiles = (missingIds?: string[]) => {
      if (!missingIds || missingIds.length === 0) return;
      void resolveUserProfiles(client, missingIds).then((map) => {
        if (cancelled || map.size === 0) return;
        setChannelMessages((prev) =>
          prev.map((m) => {
            if (!m.authorId) return m;
            const p = map.get(m.authorId);
            if (!p) return m;
            const nextAuthor = p.nickname?.trim() || m.author;
            return {
              ...m,
              author: nextAuthor,
              avatar: Array.from(nextAuthor)[0] || m.avatar,
              avatarUrl: p.avatar || m.avatarUrl,
            };
          }),
        );
      });
    };

    if (cached && cached.messages.length > 0) {
      // 命中缓存：0ms 立即展示，后台仅做 enterChannel + 增量 pull 补齐新消息
      loadedChannelIdRef.current = activeChannelId;
      latestChannelSeqRef.current = cached.maxSeq;
      setChannelMessages(cached.messages);
      setChannelMessagesOwnerId(activeChannelId);
      setChannelHasMore(cached.hasMore);
      void client.cmch.enterChannel(activeChannelId).catch(() => {});
      if (cached.maxSeq > 0) {
        void pullChannelUpdates(client, activeChannelId, cached.maxSeq, currentUserId)
          .then(({ messages: pulled, maxSeq, missingProfileIds }) => {
            if (cancelled) return;
            if (maxSeq > latestChannelSeqRef.current) {
              latestChannelSeqRef.current = maxSeq;
            }
            if (pulled.length > 0) {
              setChannelMessages((prev) => {
                const byId = new Set<string>();
                const bySeq = new Set<number>();
                for (const m of prev) {
                  if (m.id) byId.add(m.id);
                  if (m.serverMsgId) byId.add(m.serverMsgId);
                  if (m.seq && m.seq > 0) bySeq.add(m.seq);
                }
                const fresh = pulled.filter(
                  (m) =>
                    !byId.has(m.id) &&
                    !(m.serverMsgId && byId.has(m.serverMsgId)) &&
                    !(m.seq && m.seq > 0 && bySeq.has(m.seq)),
                );
                if (fresh.length === 0) return prev;
                return [...prev, ...fresh].sort(compareChannelMessageOrder);
              });
              backfillProfiles(missingProfileIds);
            }
          })
          .catch(() => {
            /* 增量补齐失败时保留缓存快照 */
          });
      }
      return () => {
        cancelled = true;
      };
    }

    // 首次进入该频道：立即清空旧频道画面并重置归属标记，并行 enterChannel + getHistory
    loadedChannelIdRef.current = "";
    latestChannelSeqRef.current = 0;
    setChannelMessages([]);
    setChannelMessagesOwnerId("");
    setChannelHasMore(false);
    void (async () => {
      try {
        const { messages, hasMore, missingProfileIds } = await syncChannelHistory(
          client,
          activeChannelId,
          currentUserId,
        );
        if (!cancelled) {
          const maxSeq = messages.reduce((acc, m) => Math.max(acc, m.seq ?? 0), 0);
          loadedChannelIdRef.current = activeChannelId;
          latestChannelSeqRef.current = maxSeq;
          setChannelMessages(messages);
          setChannelMessagesOwnerId(activeChannelId);
          setChannelHasMore(hasMore);
          setChannelSnapshotCache(activeChannelId, { messages, hasMore, maxSeq });
          backfillProfiles(missingProfileIds);
          if (spaceTabRef.current === "channel" && maxSeq > 0) {
            void client.cmch.markRead(activeChannelId, maxSeq).catch(() => {});
          }
        }
      } catch {
        if (!cancelled) {
          loadedChannelIdRef.current = activeChannelId;
          setChannelMessages([]);
          setChannelMessagesOwnerId(activeChannelId);
          setChannelHasMore(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    client,
    currentUserId,
    activeChannelId,
    setChannelMessages,
    setChannelMessagesOwnerId,
    setChannelHasMore,
    setChannels,
  ]);

    // 4. 实时推送监听：社群频道增量推送（channel:unread + pull）、1v1 私聊消息、站内通知、1v1 RTC 来电
  useEffect(() => {
    if (!client || !currentUserId) return;
    let disposed = false;
    let pulling = false;
    let pendingPull = false;

    const triggerPeerSound = (
      source: string,
      opts?: { targetId?: string; bypassSelfWindow?: boolean },
    ) => {
      if (!notifRef.current.soundEnabled || notifRef.current.dnd) return;
      if (!opts?.bypassSelfWindow) {
        if (opts?.targetId && isRecentlySelfSent(opts.targetId)) return;
        if (isRecentlySelfSentGlobal(2000)) return;
      }
      const now = Date.now();
      if (now - lastSoundAtRef.current < 600) return;
      lastSoundAtRef.current = now;
      console.debug("[misto:sound]", source, opts?.targetId || "");
      playMistoSound(notifRef.current.soundId, true);
    };

    const pushAlert = (alert: Omit<IncomingMessageAlert, "createdAt">) => {
      if (notifRef.current.dnd) return;
      setIncomingAlerts((prev) => {
        const deduped = prev.filter((item) => item.id !== alert.id);
        return [{ ...alert, createdAt: Date.now() }, ...deduped].slice(0, 5);
      });
      // 若浏览器标签页在后台（不在当前页面），同步弹系统桌面通知，点击可聚焦并直达目标会话
      showDesktopNotification({
        title: alert.subtitle ? `${alert.title} · ${alert.subtitle}` : alert.title,
        body: alert.body,
        tag: alert.id,
        onClick: () => {
          if (alert.kind === "dm" && alert.peerId) {
            setActiveDmPeerId(alert.peerId);
            setDmPeers((prev) =>
              prev.map((p) => (p.id === alert.peerId ? { ...p, unread: 0 } : p)),
            );
            setDrawer("messages");
            return;
          }
          if (alert.kind === "channel" && alert.channelId) {
            if (alert.cosmosKey) {
              setActiveCosmosKey(alert.cosmosKey);
            }
            setActiveChannelId(alert.channelId);
            setChannels((prev) =>
              prev.map((c) => (c.id === alert.channelId ? { ...c, unread: 0 } : c)),
            );
            setColdStart(false);
            setHubOpen(false);
            setDrawer(null);
            setSpaceTab("channel");
            return;
          }
          setDrawer("notifications");
        },
      });
    };

    // 登录后主动同步一次服务端站内通知，让铃铛红点与通知中心立即可见
    void client.notification
      .pull({ page: 1, size: 30 })
      .then((res) => {
        if (disposed) return;
        setSystemNotifs((res.notifications ?? []) as SystemNotifItem[]);
        setSystemNotifUnread(res.unreadCount ?? 0);
      })
      .catch(async () => {
        try {
          const cached = await client.notification.list();
          if (disposed) return;
          setSystemNotifs(cached as SystemNotifItem[]);
          setSystemNotifUnread(cached.filter((n) => !n.read).length);
        } catch {
          /* 忽略本地兜底失败 */
        }
      });

    const pullActiveChannel = async (reenter = false) => {
      const currentChannelId = activeChannelIdRef.current;
      if (!currentChannelId || disposed) return;
      if (pulling) {
        pendingPull = true;
        return;
      }
      pulling = true;
      try {
        if (reenter) {
          await client.cmch.enterChannel(currentChannelId).catch(() => {});
        }
        const { messages: pulled, maxSeq } = await pullChannelUpdates(
          client,
          currentChannelId,
          latestChannelSeqRef.current,
          currentUserId,
        );
        if (disposed || activeChannelIdRef.current !== currentChannelId) return;
        if (maxSeq > latestChannelSeqRef.current) {
          latestChannelSeqRef.current = maxSeq;
        }
        if (pulled.length > 0) {
          let latestPeerMsg: ChannelMessage | null = null;
          setChannelMessages((prev) => {
            const byId = new Set<string>();
            const bySeq = new Set<number>();
            for (const m of prev) {
              if (m.id) byId.add(m.id);
              if (m.serverMsgId) byId.add(m.serverMsgId);
              if (m.seq && m.seq > 0) bySeq.add(m.seq);
            }
            const fresh: ChannelMessage[] = [];
            for (const m of pulled) {
              const dupById = byId.has(m.id) || (m.serverMsgId ? byId.has(m.serverMsgId) : false);
              const dupBySeq = Boolean(m.seq && m.seq > 0 && bySeq.has(m.seq));
              if (dupById || dupBySeq) continue;
              if (
                m.authorId &&
                !isSelfUserId(m.authorId, currentUserId, client.user.getCurrentUser()?.userId) &&
                !isKnownSelfMessageId(m.serverMsgId) &&
                !isKnownSelfMessageId(m.id) &&
                !m.recalled
              ) {
                latestPeerMsg = m;
              }
              fresh.push(m);
            }
            if (fresh.length === 0) return prev;
            return [...prev, ...fresh].sort(compareChannelMessageOrder);
          });
          if (latestPeerMsg && !isRecentlySelfSent(currentChannelId)) {
            const peerMsg = latestPeerMsg as ChannelMessage;
            triggerPeerSound("pullActiveChannel", { targetId: currentChannelId });
            const isViewingThisChannel =
              spaceTabRef.current === "channel" &&
              !hubOpenRef.current &&
              drawerRef.current === null &&
              (typeof document === "undefined" || (!document.hidden && document.hasFocus()));
            if (!isViewingThisChannel) {
              const chName =
                channelsRef.current.find((c) => c.id === currentChannelId)?.name || "频道消息";
              pushAlert({
                id: `ch_${peerMsg.id}`,
                kind: "channel",
                title: peerMsg.author || "新消息",
                subtitle: `#${chName}`,
                body: peerMsg.text || "[新消息]",
                time: peerMsg.time || "刚刚",
                cosmosKey: activeCosmosKeyRef.current || undefined,
                channelId: currentChannelId,
              });
            }
          }
        }
      } catch {
        /* 单次增量拉取失败不打断当前消息流，下次推送或重连自动补齐 */
      } finally {
        pulling = false;
        if (pendingPull && !disposed) {
          pendingPull = false;
          void pullActiveChannel(false);
        }
      }
    };

    const bumpLocalChannelUnread = (chId: string, minCount?: number) => {
      let nextVal = Math.max(1, minCount ?? 0);
      setChannels((prev) =>
        prev.map((ch) => {
          if (ch.id !== chId) return ch;
          nextVal = Math.max(minCount ?? 0, (ch.unread ?? 0) + 1);
          return { ...ch, unread: nextVal };
        }),
      );
      const stored = readChannelUnreadMap(currentUserId);
      const merged = Math.max(nextVal, (stored[chId] ?? 0) + 1, minCount ?? 0);
      updateStoredChannelUnread(currentUserId, chId, merged);
    };

    const onChannelUnread = (event: {
      channelId?: string;
      unreadCount?: number;
      hasMention?: boolean;
    }) => {
      const chId = event?.channelId;
      if (!chId) return;
      // 服务端推回 unreadCount === 0 表示已读清空，不弹提示音也不累加未读
      if (typeof event.unreadCount === "number" && event.unreadCount <= 0) {
        updateStoredChannelUnread(currentUserId, chId, 0);
        setChannels((prev) =>
          prev.map((ch) => (ch.id === chId && ch.unread ? { ...ch, unread: 0 } : ch)),
        );
        return;
      }
      // 本端刚向该频道发出的消息回推 unread 事件时直接忽略，不响提示音不弹窗
      if (isRecentlySelfSent(chId) || isRecentlySelfSentGlobal(2000)) return;

      if (chId === activeChannelIdRef.current) {
        void pullActiveChannel(false);
        if (spaceTabRef.current !== "channel" || hubOpenRef.current) {
          bumpLocalChannelUnread(chId, event.unreadCount);
        }
      } else {
        bumpLocalChannelUnread(chId, event.unreadCount);
        triggerPeerSound("channel:unread", { targetId: chId });
        const chName = channelsRef.current.find((c) => c.id === chId)?.name || "频道";
        pushAlert({
          id: `ch_unread_${chId}_${Date.now()}`,
          kind: "channel",
          title: `#${chName}`,
          subtitle: event.hasMention ? "有人 @ 了你" : "有新的频道消息",
          body: event.hasMention ? "点击立即查看 @提及消息" : "点击进入频道查看最新消息",
          time: "刚刚",
          cosmosKey: activeCosmosKeyRef.current || undefined,
          channelId: chId,
        });
      }
    };
    client.cmty.on("channel:unread", onChannelUnread);

    // 多端已读游标同步：另一端标记频道已读时，本端立即清零/对齐未读数
    const onChannelRead = (event: {
      channelId?: string;
      unreadCount?: number;
    }) => {
      const chId = event?.channelId;
      if (!chId) return;
      const nextUnread = Math.max(0, Number(event.unreadCount ?? 0));
      updateStoredChannelUnread(currentUserId, chId, nextUnread);
      setChannels((prev) =>
        prev.map((ch) => (ch.id === chId && ch.unread !== nextUnread ? { ...ch, unread: nextUnread } : ch)),
      );
    };
    client.cmty.on("channel:read", onChannelRead);

    const memberChangeDebouncer = createCommunityMemberChangeDebouncer(1000);

    const refreshCosmosPresenceSnapshot = (cmtyId: string) => {
      if (!cmtyId || disposed) return;
      void syncCommunityMembersAndOnline(client, cmtyId)
        .then((snap) => {
          if (disposed) return;
          if (typeof snap.onlineCount === "number") {
            setCosmosList((prev) =>
              prev.map((c) => (c.key === cmtyId ? { ...c, online: snap.onlineCount! } : c)),
            );
          }
          if (snap.members && activeCosmosKeyRef.current === cmtyId) {
            setMembers(snap.members);
          }
        })
        .catch(() => {
          /* 社群非成员或短暂网络抖动时保留上次快照 */
        });
    };

    // 社群成员变动事件（CMTY/s_memberChanged）：立即对齐成员总数，并对当前停留社群做 ~1s 防抖重拉首页成员与在线人数
    const onMemberChanged = (event: {
      communityId?: string;
      memberCount?: number;
    }) => {
      const cmtyId = event?.communityId;
      if (!cmtyId) return;
      if (typeof event.memberCount === "number" && event.memberCount >= 0) {
        setCosmosList((prev) =>
          prev.map((c) => (c.key === cmtyId ? { ...c, members: event.memberCount! } : c)),
        );
      }
      if (cmtyId === activeCosmosKeyRef.current) {
        memberChangeDebouncer.schedule(cmtyId, () => {
          if (activeCosmosKeyRef.current === cmtyId) {
            refreshCosmosPresenceSnapshot(cmtyId);
          }
        });
      }
    };
    client.cmty.on("member:changed", onMemberChanged);

    // 语音频道房外实时状态推送：无需进房即可更新大厅/侧边栏在麦人数与活跃成员
    const onVoiceStateChanged = (event: {
      bizId?: string;
      roomId?: string;
      onlineCount?: number;
      activeUserIds?: string[];
    }) => {
      const targetId = event?.bizId || event?.roomId;
      if (!targetId) return;
      const count = Math.max(0, Number(event.onlineCount ?? 0));
      const activeIds = Array.isArray(event.activeUserIds) ? event.activeUserIds : [];
      setChannels((prev) =>
        prev.map((ch) =>
          ch.id === targetId || ch.id === event.roomId
            ? { ...ch, voiceOnlineCount: count, voiceActiveUserIds: activeIds }
            : ch,
        ),
      );
    };
    client.cmty.on("voice:stateChanged", onVoiceStateChanged);

    // 好友/私聊状态边界（重连 / 新加好友 / 离线补拉新会话）单次主动校准在线态。
    // 严守 SDK 边界：CONTACT 在线查询与 contact:presence 仅作用于好友/私聊（dmPeers），禁止写入社群成员栏（cosmosMembersAtom）。
    const calibrateOnlineUsers = (rawUserIds: string[]) => {
      if (disposed) return;
      const ids = Array.from(new Set(rawUserIds.map((id) => id.trim()).filter(Boolean)));
      if (ids.length === 0) return;

      const applyMap = (statusMap: Map<string, boolean>) => {
        if (disposed || statusMap.size === 0) return;
        setDmPeers((prev) => {
          let changed = false;
          const next = prev.map((p) => {
            if (!statusMap.has(p.id)) return p;
            const val = Boolean(statusMap.get(p.id));
            if (p.online === val) return p;
            changed = true;
            return { ...p, online: val };
          });
          return changed ? next : prev;
        });
      };

      if (ids.length === 1) {
        void client.online
          .checkOnlineStatus(ids[0])
          .then((res) => {
            if (!res) return;
            applyMap(new Map([[ids[0], Boolean(res.isOnline)]]));
          })
          .catch(() => {});
        return;
      }

      void client.online
        .batchCheckOnlineStatus(ids)
        .then((statuses) => {
          const map = new Map<string, boolean>();
          for (const s of statuses ?? []) {
            if (s?.userId) map.set(s.userId, Boolean(s.isOnline));
          }
          applyMap(map);
        })
        .catch(() => {});
    };

    const onContactPresence = (event: { userId?: string; isOnline?: boolean }) => {
      const uid = event?.userId?.trim();
      if (!uid) return;
      const nextOnline = Boolean(event.isOnline);
      setDmPeers((prev) => {
        if (!prev.some((p) => p.id === uid)) return prev;
        return prev.map((p) => (p.id === uid ? { ...p, online: nextOnline } : p));
      });
    };
    client.contact.on("contact:presence", onContactPresence);

    // 统一将某用户的最新昵称/头像实时同步到私聊、成员列表、频道消息、干货帖与本地频道缓存
    const applyUserProfileUpdate = (uid: string, nextName?: string, nextAvatar?: string) => {
      const cleanId = uid.trim();
      if (!cleanId) return;
      const trimmedName = nextName?.trim() || "";
      const trimmedAvatar = nextAvatar?.trim() || "";
      if (!trimmedName && !trimmedAvatar) return;

      setDmPeers((prev) =>
        prev.map((p) => {
          if (p.id !== cleanId) return p;
          const displayName = trimmedName || p.name;
          return {
            ...p,
            name: displayName,
            avatar: Array.from(displayName)[0] || p.avatar,
            avatarUrl: trimmedAvatar || p.avatarUrl,
          };
        }),
      );
      setMembers((prev) =>
        prev.map((m) => {
          if (m.id !== cleanId) return m;
          const displayName = trimmedName || m.name;
          return {
            ...m,
            name: displayName,
            avatar: Array.from(displayName)[0] || m.avatar,
            avatarUrl: trimmedAvatar || m.avatarUrl,
          };
        }),
      );
      const patchMsg = (m: ChannelMessage): ChannelMessage => {
        if (m.authorId !== cleanId) return m;
        const displayName = trimmedName || m.author;
        return {
          ...m,
          author: displayName,
          avatar: Array.from(displayName)[0] || m.avatar,
          avatarUrl: trimmedAvatar || m.avatarUrl,
        };
      };
      setChannelMessages((prev) => prev.map(patchMsg));
      for (const [chKey, snap] of channelMsgCache.entries()) {
        if (snap.messages.some((m) => m.authorId === cleanId)) {
          channelMsgCache.set(chKey, {
            ...snap,
            messages: snap.messages.map(patchMsg),
          });
        }
      }
      if (trimmedName) {
        setForumPosts((prev) =>
          prev.map((p) => (p.authorId === cleanId ? { ...p, author: trimmedName } : p)),
        );
      }
      if (isSelfUserId(cleanId, currentUserId)) {
        setProfile((prev) => ({
          ...prev,
          name: trimmedName || prev.name,
        }));
      }
    };

    const unsubProfileChanged = client.user.on("profileChanged", (event) => {
      const uid = event?.userId?.trim();
      if (!uid) return;
      applyUserProfileUpdate(uid, event.profile?.nickname, event.profile?.avatar);
      if (isSelfUserId(uid, currentUserId) && typeof event.profile?.signature === "string") {
        setProfile((prev) => ({ ...prev, bio: event.profile.signature ?? prev.bio }));
      }
    });

    const onContactUpdated = (event: {
      contact?: {
        contactUserId?: string;
        remark?: string;
        nickname?: string;
        avatar?: string;
        onlineStatus?: number;
      };
    }) => {
      const c = event?.contact;
      const uid = c?.contactUserId?.trim();
      if (!uid) return;
      const displayName = c?.remark?.trim() || c?.nickname?.trim() || uid;
      const nextAvatar = c?.avatar?.trim() || undefined;
      const nextOnline = typeof c?.onlineStatus === "number" ? c.onlineStatus === 1 : undefined;
      setDmPeers((prev) => {
        const exists = prev.some((p) => p.id === uid);
        if (exists) {
          return prev.map((p) =>
            p.id === uid
              ? {
                  ...p,
                  name: displayName,
                  avatar: Array.from(displayName)[0] || p.avatar,
                  avatarUrl: nextAvatar || p.avatarUrl,
                  online: nextOnline ?? p.online,
                }
              : p,
          );
        }
        return [
          {
            id: uid,
            name: displayName,
            avatar: Array.from(displayName)[0] || "友",
            avatarUrl: nextAvatar,
            color: pickAvatarColor(uid),
            online: nextOnline ?? false,
            unread: 0,
            pinned: false,
            preview: "我们已经成为好友，开始私聊吧",
            time: "刚刚",
            msgs: [],
          },
          ...prev,
        ];
      });
      applyUserProfileUpdate(uid, c?.nickname, nextAvatar);
      if (!c?.remark?.trim() && (!isRealNickname(c?.nickname, uid) || !nextAvatar)) {
        void resolveUserProfiles(client, [uid])
          .then((map) => {
            if (disposed) return;
            const resolved = map.get(uid);
            if (!resolved) return;
            const liveNick = isRealNickname(resolved.nickname, uid)
              ? resolved.nickname.trim()
              : undefined;
            if (liveNick || resolved.avatar) {
              applyUserProfileUpdate(uid, liveNick, resolved.avatar);
            }
          })
          .catch(() => {});
      }
      // 新增或更新好友时若推送未携带准确在线态，主动查一次当前在线快照
      if (nextOnline === undefined) {
        calibrateOnlineUsers([uid]);
      }
    };
    client.contact.on("contact:updated", onContactUpdated);

    const onContactRequest = (event: {
      request?: {
        requestId?: string | number;
        requesterId?: string;
        requesterName?: string;
        message?: string;
      };
    }) => {
      const r = event?.request;
      if (!r?.requestId) return;
      const id = String(r.requestId);
      const requesterId = r.requesterId || "";
      setFriendRequests((prev) => {
        if (prev.some((item) => item.id === id)) return prev;
        return [
          {
            id,
            requesterId,
            name: r.requesterName || requesterId || "新朋友",
            note: r.message || "请求添加你为好友",
          },
          ...prev,
        ];
      });
      if (requesterId && !isRealNickname(r.requesterName, requesterId)) {
        void resolveUserProfiles(client, [requesterId])
          .then((map) => {
            if (disposed) return;
            const resolved = map.get(requesterId);
            if (!resolved || !isRealNickname(resolved.nickname, requesterId)) return;
            const liveNick = resolved.nickname.trim();
            setFriendRequests((prev) =>
              prev.map((item) => (item.id === id ? { ...item, name: liveNick } : item)),
            );
          })
          .catch(() => {});
      }
    };
    client.contact.on("contact:request", onContactRequest);

    const onContactRequestsRefreshed = (event: {
      requests?: Array<{
        requestId?: string | number;
        requesterId?: string;
        requesterName?: string;
        message?: string;
        status?: number;
      }>;
    }) => {
      const list = event?.requests;
      if (!Array.isArray(list)) return;
      const pending = list.filter((r) => r.status === undefined || r.status === 0);
      setFriendRequests(
        pending.map((r) => ({
          id: String(r.requestId),
          requesterId: r.requesterId || "",
          name: r.requesterName || r.requesterId || "新朋友",
          note: r.message || "请求添加你为好友",
        })),
      );
    };
    client.contact.on("contact:requestsRefreshed", onContactRequestsRefreshed);

    const onContactEvent = (event: { action?: string; raw?: Record<string, unknown> }) => {
      const action = String(event?.action || "").toLowerCase();
      if (action.includes("remove") || action.includes("delete")) {
        const removedId = String(
          event?.raw?.contactUserId || event?.raw?.targetUserId || event?.raw?.userId || "",
        ).trim();
        if (removedId) {
          setDmPeers((prev) => prev.filter((p) => p.id !== removedId));
        }
      }
    };
    client.contact.on("contact:event", onContactEvent);

    const refreshActiveCosmosOnline = () => {
      const key = activeCosmosKeyRef.current;
      if (!key || disposed) return;
      refreshCosmosPresenceSnapshot(key);
    };

    let wasOnline = client.connection.getSnapshot().availability === "online";
    const offConnWatch = client.connection.watch((snapshot) => {
      const isOnline = snapshot.availability === "online";
      if (isOnline && !wasOnline) {
        if (!cosmosSyncedRef.current) {
          void syncCosmosList(client)
            .then((cosmos) => {
              if (disposed) return;
              cosmosSyncedRef.current = true;
              const deepLinkKey =
                pendingDeepLinkCosmosRef.current || readCosmosQueryFromLocation();
              const persisted = readLastShellView(currentUserId);
              const resolved = resolveInitialShellView({
                cosmos,
                persisted,
                deepLinkCosmosKey: deepLinkKey,
                enablePublicVoice: featureFlags.enablePublicVoice,
              });
              setCosmosList(cosmos);
              setColdStart(resolved.coldStart);
              setHubOpen(resolved.hubOpen);
              setActiveCosmosKey(resolved.cosmosKey);
              setSpaceTab(resolved.spaceTab);
              setActiveChannelId(resolved.channelId);
              if (deepLinkKey) {
                setPendingDeepLinkCosmos("");
              }
              setCosmosViewHydratedUser(currentUserId);
            })
            .catch(() => {});
        }
        if (activeChannelIdRef.current) {
          void pullActiveChannel(true);
        }
        refreshActiveCosmosOnline();
        // 断线重连恢复后，一次性批量校准所有好友/私聊对象在线态，补齐断网期间错过的推送
        calibrateOnlineUsers(dmPeersRef.current.map((p) => p.id));
      }
      wasOnline = isOnline;
    });

    // 已进入频道的在线成员与同账号多端，服务端直接推送 CMCH/push（完整 ImMessage）
    const unsubCmchPush = client.listen("CMCH", "push", (envelope) => {
      const msg = (envelope?.payload ?? envelope) as {
        serverMsgId?: string;
        clientMsgId?: string;
        conversationId?: string;
        conversationSeq?: number;
        messageType?: number;
        from?: string;
        fromId?: string;
        senderId?: string;
        to?: string;
        nick?: string;
        sendTime?: number;
        recalled?: boolean;
        deleted?: boolean;
        payload?: Record<string, unknown>;
      };
      const senderId = msg?.from || msg?.fromId || msg?.senderId || "";
      // 过滤已读回执/状态类消息（STATUS=30）与已删除消息
      if (!msg || !senderId || msg.deleted || msg.messageType === 30) return;
      const targetChannelId = msg.to || msg.conversationId || "";
      if (!targetChannelId) return;

      const isMe =
        isSelfUserId(senderId, currentUserId, client.user.getCurrentUser()?.userId) ||
        isKnownSelfMessageId(msg.serverMsgId) ||
        isKnownSelfMessageId(msg.clientMsgId);
      const id =
        msg.serverMsgId ||
        msg.clientMsgId ||
        (msg.conversationSeq ? `cm_${msg.conversationSeq}` : `cm_live_${Date.now()}`);
      const replyMeta = msg.recalled ? {} : extractReplyFromPayload(msg.payload);
      const imgMeta = msg.recalled ? {} : extractImagePayload(msg.payload);
      const text = msg.recalled
        ? "消息已撤回"
        : imgMeta.imageUrl
          ? "[图片]"
          : extractPayloadText(msg.payload);
      const time = formatShortTime(msg.sendTime);
      const cached = client.user.getCachedProfile(senderId);
      const author =
        msg.nick?.trim() ||
        cached?.nickname?.trim() ||
        (isMe
          ? userRef.current?.nickname || client.user.getCurrentUser()?.nickname || currentUserId
          : senderId);

      if (targetChannelId === activeChannelIdRef.current) {
        const seq = Number(msg.conversationSeq || 0);
        if (seq > latestChannelSeqRef.current) {
          latestChannelSeqRef.current = seq;
        }
        const avatarUrl = cached?.avatar || undefined;

        setChannelMessages((prev) => {
          const exists = prev.some(
            (m) =>
              m.id === id ||
              (msg.serverMsgId && m.serverMsgId === msg.serverMsgId) ||
              (seq > 0 && m.seq === seq),
          );
          if (exists) {
            return prev
              .map((m) => {
                const matched =
                  m.id === id ||
                  (msg.serverMsgId && m.serverMsgId === msg.serverMsgId) ||
                  (seq > 0 && m.seq === seq);
                if (!matched) return m;
                return {
                  ...m,
                  seq: seq > 0 ? seq : m.seq,
                  sentAtMs: msg.sendTime || m.sentAtMs,
                  quote: m.quote ?? replyMeta.quote,
                  replyToId: m.replyToId ?? replyMeta.replyToId,
                  ...(msg.recalled ? { recalled: true, text: "消息已撤回" } : {}),
                };
              })
              .sort(compareChannelMessageOrder);
          }
          const next: ChannelMessage = {
            id,
            serverMsgId: msg.serverMsgId,
            seq: seq || undefined,
            sentAtMs: msg.sendTime || Date.now(),
            authorId: senderId,
            author,
            avatar: Array.from(author.trim())[0] || "M",
            avatarUrl,
            color: pickAvatarColor(senderId || author),
            role: "",
            time,
            text,
            ...(replyMeta.quote ? { quote: replyMeta.quote } : {}),
            ...(replyMeta.replyToId ? { replyToId: replyMeta.replyToId } : {}),
            ...imgMeta,
            ...(imgMeta.imageUrl ? { isImage: true } : {}),
            recalled: Boolean(msg.recalled),
          };
          return [...prev, next].sort(compareChannelMessageOrder);
        });

        // 可见即上报（对齐 im-web）：正在查看该活跃频道时，把已展示的最新 seq（含本端刚发出的消息）
        // 上报服务端已读游标，使自发消息与他人新消息都不会被算进未读。markRead 服务端幂等单调，可安全频繁调用。
        if (seq > 0) {
          const isViewingActiveChannel =
            spaceTabRef.current === "channel" &&
            !hubOpenRef.current &&
            drawerRef.current === null &&
            (typeof document === "undefined" || (!document.hidden && document.hasFocus()));
          if (isViewingActiveChannel) {
            void client.cmch.markRead(targetChannelId, seq).catch(() => {});
            updateStoredChannelUnread(currentUserId, targetChannelId, 0);
            setChannels((prev) =>
              prev.map((c) => (c.id === targetChannelId && c.unread ? { ...c, unread: 0 } : c)),
            );
          }
        }

        // 若发件人资料未命中缓存，异步补齐真实昵称与头像
        if (!cached?.nickname && !isMe) {
          void resolveUserProfiles(client, [senderId]).then((map) => {
            const p = map.get(senderId);
            if (!p || disposed) return;
            setChannelMessages((prev) =>
              prev.map((m) =>
                m.authorId === senderId
                  ? {
                      ...m,
                      author: p.nickname || m.author,
                      avatar: Array.from((p.nickname || m.author).trim())[0] || m.avatar,
                      avatarUrl: p.avatar || m.avatarUrl,
                    }
                  : m,
              ),
            );
          });
        }

        if (!isMe && !msg.recalled) {
          const isViewingThisChannel =
            spaceTabRef.current === "channel" &&
            !hubOpenRef.current &&
            drawerRef.current === null &&
            (typeof document === "undefined" || (!document.hidden && document.hasFocus()));
          if (!isViewingThisChannel) {
            bumpLocalChannelUnread(targetChannelId);
            const chName =
              channelsRef.current.find((c) => c.id === targetChannelId)?.name || "频道消息";
            pushAlert({
              id: `ch_${id}`,
              kind: "channel",
              title: author,
              subtitle: `#${chName}`,
              body: formatMessagePreview(text, localeRef.current),
              time,
              cosmosKey: activeCosmosKeyRef.current || undefined,
              channelId: targetChannelId,
            });
          }
          triggerPeerSound("CMCH/push:active", { targetId: targetChannelId });
        }
      } else if (!isMe && !msg.recalled) {
        bumpLocalChannelUnread(targetChannelId);
        triggerPeerSound("CMCH/push:other", { targetId: targetChannelId });
        const chName =
          channelsRef.current.find((c) => c.id === targetChannelId)?.name || "频道消息";
        pushAlert({
          id: `ch_${id}`,
          kind: "channel",
          title: author,
          subtitle: `#${chName}`,
          body: formatMessagePreview(text, localeRef.current),
          time,
          cosmosKey: activeCosmosKeyRef.current || undefined,
          channelId: targetChannelId,
        });
      }
    });

    const unsubMessage = client.listen("MESSAGE", "receive", (envelope) => {
      const msg = (envelope?.payload ?? envelope) as {
        serverMsgId?: string;
        clientMsgId?: string;
        conversationId?: string;
        conversationSeq?: number;
        messageType?: number;
        from?: string;
        fromId?: string;
        senderId?: string;
        to?: string;
        nick?: string;
        sendTime?: number;
        recalled?: boolean;
        deleted?: boolean;
        payload?: Record<string, unknown>;
      };
      const senderId = msg?.from || msg?.fromId || msg?.senderId || "";
      if (!msg || !senderId) return;
      // 过滤已读回执/状态类（STATUS=30）、系统类（SYSTEM=21）、已撤回/删除或非实时推送（如 pull 补洞）
      if (msg.messageType === 30 || msg.messageType === 21 || msg.deleted) return;
      const isLivePush = !envelope?.method || envelope.method === "push";
      const text = extractPayloadText(msg.payload);
      const time = formatShortTime(msg.sendTime);
      const isMe =
        isSelfUserId(senderId, currentUserId, client.user.getCurrentUser()?.userId) ||
        isKnownSelfMessageId(msg.serverMsgId) ||
        isKnownSelfMessageId(msg.clientMsgId);
      // 实时频道图片同样是标准 IMAGE 消息，首帧就带上原图/缩略图与加密元数据，避免等历史重拉才显示。
      const imgMeta = msg.recalled ? {} : extractImagePayload(msg.payload);
      const replyMeta = msg.recalled ? {} : extractReplyFromPayload(msg.payload);

      if (
        msg.to === activeChannelIdRef.current ||
        msg.conversationId === activeChannelIdRef.current
      ) {
        setChannelMessages((prev) => {
          const id = msg.serverMsgId || msg.clientMsgId || `live_${Date.now()}`;
          if (prev.some((m) => m.id === id)) return prev;
          const author =
            msg.nick ||
            (isMe
              ? userRef.current?.nickname || client.user.getCurrentUser()?.nickname || currentUserId
              : senderId);
          return [
            ...prev,
            {
              id,
              serverMsgId: msg.serverMsgId,
              seq: msg.conversationSeq,
              sentAtMs: msg.sendTime || Date.now(),
              authorId: senderId,
              author,
              avatar: Array.from(author.trim())[0] || "M",
              color: pickAvatarColor(senderId || author),
              role: "",
              time,
              text: imgMeta.imageUrl ? "[图片]" : text,
              ...(replyMeta.quote ? { quote: replyMeta.quote } : {}),
              ...(replyMeta.replyToId ? { replyToId: replyMeta.replyToId } : {}),
              ...imgMeta,
              ...(imgMeta.imageUrl ? { isImage: true } : {}),
            },
          ];
        });
      } else if (!isMe || parseCallRecord(msg.payload)) {
        const callRecord = msg.recalled ? null : parseCallRecord(msg.payload);
        // 服务端生成的通话记录可能记在主叫名下：主叫本机也要把记录落到对端会话里。
        const peerId = isMe ? (msg.to && msg.to !== currentUserId ? msg.to : "") : senderId;
        if (!peerId) return;
        const isViewingThisDm =
          drawerRef.current === "messages" &&
          activeDmPeerIdRef.current === peerId &&
          (typeof document === "undefined" || (!document.hidden && document.hasFocus()));
        const cached = client.user.getCachedProfile(peerId);
        // 自己的通话记录不能拿自己的 nick 当对端昵称。
        const displayName = (isMe ? "" : msg.nick?.trim()) || cached?.nickname?.trim() || peerId;

        setDmPeers((prev) => {
          const idx = prev.findIndex((p) => p.id === peerId);
          const imgMeta = msg.recalled ? {} : extractImagePayload(msg.payload);
          const displayPreview = formatMessagePreview(
            imgMeta.imageUrl ? "[图片]" : text,
            localeRef.current,
          );
          const nextMsg = {
            id: msg.serverMsgId || `dm_${Date.now()}`,
            serverMsgId: msg.serverMsgId,
            seq: typeof msg.conversationSeq === "number" ? msg.conversationSeq : undefined,
            sentAtMs: msg.sendTime || Date.now(),
            from: (isMe ? "me" : "peer") as "me" | "peer",
            text: imgMeta.imageUrl ? displayPreview : text,
            ...(replyMeta.quote ? { quote: replyMeta.quote } : {}),
            ...(replyMeta.replyToId ? { replyToId: replyMeta.replyToId } : {}),
            ...imgMeta,
            time,
            ...(callRecord ? { callKind: callRecord.kind, callStatus: callRecord.status } : {}),
          };
          if (idx >= 0) {
            return prev.map((p, i) =>
              i === idx
                ? {
                    ...p,
                    conversationId: msg.conversationId || p.conversationId,
                    preview: displayPreview,
                    time,
                    unread: isMe ? p.unread : isViewingThisDm ? 0 : p.unread + 1,
                    msgs: [...p.msgs, nextMsg],
                  }
                : p,
            );
          }
          return [
            {
              id: peerId,
              conversationId: msg.conversationId,
              name: displayName,
              avatar: Array.from(displayName.trim())[0] || "友",
              color: pickAvatarColor(peerId),
              online: isLivePush && !isMe,
              unread: isMe ? 0 : isViewingThisDm ? 0 : 1,
              pinned: false,
              preview: displayPreview,
              time,
              msgs: [nextMsg],
            },
            ...prev,
          ];
        });
        if (!isLivePush || isMe) {
          calibrateOnlineUsers([peerId]);
        }

        if (isLivePush && !isMe && !msg.recalled && !isViewingThisDm) {
          pushAlert({
            id: `dm_${msg.serverMsgId || msg.clientMsgId || Date.now()}`,
            kind: "dm",
            title: displayName,
            subtitle: "新私聊消息",
            body: formatMessagePreview(text, localeRef.current),
            time,
            peerId,
          });
        }
      }

      if (!isMe && isLivePush && !msg.recalled) {
        triggerPeerSound("MESSAGE/receive", { targetId: msg.conversationId || senderId });
      }
    });

    // 实时接收服务端站内通知推送（APP/s_ntfs）
    const unsubNotifPush = client.listen("APP", "s_ntfs", (envelope) => {
      const payload = (envelope?.payload ?? envelope) as {
        sync?: string;
        notification?: SystemNotifItem | null;
      };
      const item = payload?.notification;
      if (!item || !item.eventId) return;
      const sync = String(payload?.sync || "upsert").toLowerCase();
      if (sync === "delete") {
        setSystemNotifs((prev) => {
          const next = prev.filter((n) => n.eventId !== item.eventId);
          setSystemNotifUnread(next.filter((n) => !n.read).length);
          return next;
        });
        return;
      }
      setSystemNotifs((prev) => {
        const exists = prev.some((n) => n.eventId === item.eventId);
        const next = exists
          ? prev.map((n) => (n.eventId === item.eventId ? item : n))
          : [item, ...prev];
        setSystemNotifUnread(next.filter((n) => !n.read).length);
        return next;
      });
      if (sync === "upsert" && !item.read) {
        triggerPeerSound("APP/s_ntfs", { bypassSelfWindow: true });
        const formatted = formatSystemNotification(item);
        pushAlert({
          id: `ntf_${item.eventId}`,
          kind: "system",
          title: formatted.title,
          subtitle: `${formatted.kindLabel}通知`,
          body: formatted.body,
          time: formatShortTime(item.occurredAt),
        });
      }
      // 收到联系人相关实时通知（如新的好友申请/对方已同意）时，立即同步最新待处理好友申请
      if (item.kind === "contact") {
        void client.contact
          .listRequests(0 as never, 1, 30, 0 as never)
          .then((res) => {
            if (disposed) return;
            setFriendRequests(
              (res.requests ?? []).map((r) => ({
                id: String(r.requestId),
                requesterId: r.requesterId,
                name: r.requesterName || r.requesterId || "新朋友",
                note: r.message || "请求添加你为好友",
              })),
            );
          })
          .catch(() => {
            /* 忽略实时刷新失败 */
          });
      }
    });

    /** 来电资料兜底 + 失焦时的桌面通知；昵称解析失败不阻塞响铃。 */
    const notifyIncomingCall = (call: ActiveCallState) => {
      const peerId = call.peerId;
      if (!peerId) return;
      const unresolved = !call.peerName || call.peerName === peerId;
      if (unresolved) {
        void resolveUserProfiles(client, [peerId])
          .then((profiles) => {
            const nickname = profiles.get(peerId)?.nickname?.trim();
            if (!nickname || disposed) return;
            setActiveCall((prev) =>
              prev && prev.callId === call.callId ? { ...prev, peerName: nickname } : prev,
            );
          })
          .catch(() => {
            /* 资料接口失败时保留“对方/ID”展示 */
          });
      }
      if (notifRef.current.dnd) return;
      showDesktopNotification({
        title:
          call.peerName && call.peerName !== peerId
            ? `${call.peerName} 的${call.kind}通话`
            : `收到${call.kind}通话邀请`,
        body: "点击回到 Misto 接听",
        tag: `call-${call.callId || "unknown"}`,
        onClick: () => {
          setActiveDmPeerId(peerId);
          setDrawer("messages");
          setHubOpen(false);
        },
      });
    };

    const unsubRtc = client.listen("RTC", "s_call", (envelope) => {
      const call = envelope?.payload;
      if (!call) return;
      const transition = applyCallPush(activeCallRef.current, call, currentUserId, (peerId) =>
        dmPeersRef.current.find((peer) => peer.id === peerId)?.name || peerId,
      );
      if (transition.action === "ignore") return;
      if (transition.action === "busy") {
        // 已在呼叫/通话中：自动拒接第二路来电，避免覆盖当前通话条。
        void client.rtc.reject(transition.callId).catch(() => {});
        setToast("你正在通话中，已拒绝新的来电");
        return;
      }
      if (transition.action === "clear") {
        setActiveCall(null);
        if (transition.toast) setToast(transition.toast);
        return;
      }
      setActiveCall(transition.call);
      if (transition.incomingRing) {
        notifyIncomingCall(transition.call);
      }
    });

    // 刷新/重连后 s_call 不会补发：用 pending 恢复仍在响铃或已接通的通话。
    void client.rtc
      .pending()
      .then((calls) => {
        if (disposed || calls.length === 0) return;
        const restored = pickPendingCall(calls, currentUserId, (peerId) =>
          dmPeersRef.current.find((peer) => peer.id === peerId)?.name ||
          client.user.getCachedProfile(peerId)?.nickname?.trim() ||
          peerId,
        );
        if (!restored) return;
        setActiveCall((prev) => prev ?? restored);
        if (restored.status === "ringing" && restored.direction === "incoming") {
          triggerPeerSound("RTC/pending", { bypassSelfWindow: true });
          notifyIncomingCall(restored);
        }
      })
      .catch(() => {
        /* 服务端未启用 pending 或未登录时静默降级 */
      });

    return () => {
      disposed = true;
      memberChangeDebouncer.cancelAll();
      unsubProfileChanged();
      client.contact.off("contact:presence", onContactPresence);
      client.contact.off("contact:updated", onContactUpdated);
      client.contact.off("contact:request", onContactRequest);
      client.contact.off("contact:requestsRefreshed", onContactRequestsRefreshed);
      client.contact.off("contact:event", onContactEvent);
      client.cmty.off("channel:unread", onChannelUnread);
      client.cmty.off("channel:read", onChannelRead);
      client.cmty.off("member:changed", onMemberChanged);
      client.cmty.off("voice:stateChanged", onVoiceStateChanged);
      offConnWatch();
      unsubCmchPush();
      unsubMessage();
      unsubNotifPush();
      unsubRtc();
    };
  }, [
    client,
    currentUserId,
    setActiveCall,
    setActiveChannelId,
    setActiveCosmosKey,
    setActiveDmPeerId,
    setChannelMessages,
    setChannels,
    setColdStart,
    setCosmosList,
    setCosmosViewHydratedUser,
    setDmPeers,
    setDrawer,
    setForumPosts,
    setFriendRequests,
    setHubOpen,
    setIncomingAlerts,
    setMembers,
    setPendingDeepLinkCosmos,
    setProfile,
    setSpaceTab,
    setSystemNotifs,
    setSystemNotifUnread,
  ]);
}
