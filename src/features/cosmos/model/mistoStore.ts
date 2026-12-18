"use client";
/** Misto · 奇点俱乐部核心领域状态（全量由 @astro/sdk 实时同步驱动，无内置测试假数据）。 */
import { atom } from "jotai";
import {
  DEFAULT_ROLES,
  type CosmosChannel,
  type CosmosRole,
} from "@/features/cosmos/permissions";

export interface CosmosItem {
  key: string;
  cat: string;
  name: string;
  avatar: string;
  avatarUrl?: string;
  bannerUrl?: string;
  themeColor?: string;
  gradient: string;
  vis: "公开" | "私密";
  accessRule?: "open" | "apply" | "invite";
  members: number;
  online: number;
  joined: boolean;
  desc: string;
  sampleCh: string;
  headline: string;
  voiceTitle: string;
  ownerId?: string;
}

export interface ChannelGroup {
  id: string;
  name: string;
}

export interface ChannelMessage {
  id: string;
  serverMsgId?: string;
  seq?: number;
  sentAtMs?: number;
  authorId?: string;
  author: string;
  avatar: string;
  avatarUrl?: string;
  color: string;
  role: string;
  time: string;
  text: string;
  quote?: string | null;
  /** 被引用原消息 ID（优先 serverMsgId），用于点击引用条精准跳转定位 */
  replyToId?: string;
  translation?: string | null;
  hideTrans?: boolean;
  isImage?: boolean;
  /** 标准 IMAGE 消息原图地址（密文或明文） */
  imageUrl?: string;
  /** 标准 IMAGE 消息缩略图地址 */
  thumbnailUrl?: string;
  /** 原图 AES-256-GCM 加密元数据 */
  originalEncryption?: MediaEncryptionPayload;
  /** 缩略图 AES-256-GCM 加密元数据 */
  thumbnailEncryption?: MediaEncryptionPayload;
  recalled?: boolean;
  status?: "sending" | "failed";
  errorText?: string;
}

export interface ForumComment {
  id: string;
  author: string;
  authorId?: string;
  time: string;
  text: string;
}

export interface ForumPost {
  id: string;
  channelId?: string;
  channelName?: string;
  version?: number;
  contentVersion?: number;
  tag: string;
  tags?: string[];
  author: string;
  authorId?: string;
  time: string;
  pinned: boolean;
  essence: boolean;
  locked: boolean;
  /** 作者是否申请对外预览/审核展示 */
  previewable?: boolean;
  /** 管理员是否已审核通过 */
  previewApproved?: boolean;
  likes: number;
  commentCount?: number;
  reactedByMe?: boolean;
  bookmarkedByMe?: boolean;
  title: string;
  aiSummary: string;
  body: string;
  comments: ForumComment[];
}

export interface CosmosMember {
  id: string;
  name: string;
  avatar: string;
  avatarUrl?: string;
  color: string;
  roleCode: string;
  roleName?: string;
  online?: boolean;
}

export interface MediaEncryptionPayload {
  algorithm: string;
  key: Uint8Array;
  iv: Uint8Array;
  mimeType?: string;
  ciphertextSha256?: Uint8Array;
}

export interface DmMessage {
  id: string;
  serverMsgId?: string;
  seq?: number;
  sentAtMs?: number;
  from: "me" | "peer";
  text: string;
  /** 引用摘要快照 */
  quote?: string | null;
  /** 被引用原消息 ID（优先 serverMsgId），用于点击引用条精准跳转定位 */
  replyToId?: string;
  /** 标准 IMAGE 消息原图地址（密文或明文） */
  imageUrl?: string;
  /** 标准 IMAGE 消息缩略图地址 */
  thumbnailUrl?: string;
  /** 原图 AES-256-GCM 加密元数据 */
  originalEncryption?: MediaEncryptionPayload;
  /** 缩略图 AES-256-GCM 加密元数据 */
  thumbnailEncryption?: MediaEncryptionPayload;
  trans?: string | null;
  hideTrans?: boolean;
  time: string;
  recalled?: boolean;
  status?: "sending" | "failed";
  errorText?: string;
  /** NET_CALL 通话记录：语音/视频；普通消息为空 */
  callKind?: "语音" | "视频";
  /** NetCallStatus 数值，用于气泡/预览区分未接、拒接等 */
  callStatus?: number;
}

export interface DmPeer {
  id: string;
  conversationId?: string;
  name: string;
  avatar: string;
  avatarUrl?: string;
  color: string;
  online: boolean;
  unread: number;
  pinned: boolean;
  preview: string;
  time: string;
  msgs: DmMessage[];
}

export interface FriendRequestItem {
  id: string;
  requesterId: string;
  name: string;
  note: string;
}

export interface BlockedUserItem {
  userId: string;
  name: string;
}

export interface JoinRequest {
  id: string;
  numericRequestId?: number;
  name: string;
  cosmosName: string;
  note: string;
  time: string;
}

export interface ActiveCallState {
  callId?: string;
  /** RTC 媒体房间号（服务端下发；缺省时回落到 callId） */
  roomId?: string;
  peerId?: string;
  peerName: string;
  kind: "语音" | "视频";
  direction?: "outgoing" | "incoming";
  status?: "ringing" | "connected";
}

export interface IncomingMessageAlert {
  id: string;
  kind: "dm" | "channel" | "system";
  title: string;
  subtitle?: string;
  body: string;
  time: string;
  peerId?: string;
  cosmosKey?: string;
  channelId?: string;
  createdAt: number;
}

export interface SystemNotifItem {
  eventId: string;
  kind: string;
  operation: string;
  templateKey: string;
  templateArgs: Record<string, string>;
  actor?: {
    userId: string;
    nickname?: string;
    avatar?: string;
  };
  read: boolean;
  occurredAt: number;
}

export type PersonaRole = "owner" | "admin" | "member";

export const cosmosListAtom = atom<CosmosItem[]>([]);
export const activeCosmosKeyAtom = atom<string>("");
export const personaAtom = atom<PersonaRole>("member");
export const rolesAtom = atom<CosmosRole[]>([...DEFAULT_ROLES]);

export const channelGroupsAtom = atom<ChannelGroup[]>([]);
export const channelsAtom = atom<CosmosChannel[]>([]);
export const activeChannelIdAtom = atom<string>("");
export const channelMessagesAtom = atom<ChannelMessage[]>([]);
/** 标记当前 channelMessagesAtom 真实归属的频道 ID，切换中或未就绪时为空字符串，防止跨频道串数据。 */
export const channelMessagesOwnerIdAtom = atom<string>("");
export const channelHasMoreHistoryAtom = atom<boolean>(false);

export const forumPostsAtom = atom<ForumPost[]>([]);
export const activeForumChannelIdAtom = atom<string>("all");
export const activeForumPostIdAtom = atom<string | null>(null);
export const forumReturnTabAtom = atom<"channel" | null>(null);
export const cosmosMembersAtom = atom<CosmosMember[]>([]);
export const dmPeersAtom = atom<DmPeer[]>([]);
export const activeDmPeerIdAtom = atom<string | null>(null);
export const friendRequestsAtom = atom<FriendRequestItem[]>([]);
export const joinRequestsAtom = atom<JoinRequest[]>([]);
export const blockedUsersAtom = atom<BlockedUserItem[]>([]);

export const profileInfoAtom = atom({ name: "", bio: "" });
export const activeCallAtom = atom<ActiveCallState | null>(null);
export const incomingAlertsAtom = atom<IncomingMessageAlert[]>([]);
export const systemNotificationsAtom = atom<SystemNotifItem[]>([]);
export const systemNotifUnreadAtom = atom<number>(0);
export const coldStartModeAtom = atom<boolean>(false);
export const sdkSyncingAtom = atom<boolean>(false);
export const toastAtom = atom<string>("");
