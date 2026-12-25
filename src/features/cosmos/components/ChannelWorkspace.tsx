"use client";
/** 频道 IM 工作区：支持频道搜索与折叠分组、私有频道严格隐藏、引用回复、翻译、撤回、举报、历史搜索与在线成员栏。 */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import type { ReportTarget } from "@/features/safety/ReportDialog";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  CornerUpLeft,
  FileText,
  Hash,
  Heart,
  Image as ImageIcon,
  Lock,
  Menu,
  MessageSquare,
  Mic,
  Pin,
  Search,
  Settings2,
  Sparkles,
  UserPlus,
  Users,
  VolumeX,
  X,
} from "lucide-react";
import {
  activeChannelIdAtom,
  activeCosmosKeyAtom,
  activeDmPeerIdAtom,
  activeForumChannelIdAtom,
  activeForumPostIdAtom,
  channelGroupsAtom,
  channelHasMoreHistoryAtom,
  channelMessagesAtom,
  channelMessagesOwnerIdAtom,
  channelsAtom,
  cosmosListAtom,
  cosmosMembersAtom,
  dmPeersAtom,
  forumPostsAtom,
  forumReturnTabAtom,
  personaAtom,
  profileInfoAtom,
  rolesAtom,
  toastAtom,
  type CosmosMember,
} from "../model/mistoStore";
import {
  canAccessChannel,
  canSpeakInChannel,
  hasPermission,
  resolveCommunityRoleName,
} from "../permissions";
import { describeMemberDmDenial } from "../memberPolicy";
import { pickVisibleChannel } from "../channelSelection";
import {
  createCommunityMemberChangeDebouncer,
  partitionMembersByPresence,
} from "../communityPresence";
import { activeSpaceTabAtom, drawerAtom, localeAtom } from "@/shared/state/appAtoms";
import { useMistoT } from "@/shared/i18n/messages";
import { BACK_PRIORITY, useBackLayer } from "@/shared/lib/backNavigation";
import { formatMessagePreview } from "@/shared/lib/formatMessagePreview";
import {
  findQuotedTargetMessage,
  formatReplyQuoteLabel,
  REPLY_CONV_TYPE_CHANNEL,
  scrollChildIntoContainerCenter,
  type ReplyTargetDraft,
} from "@/shared/lib/messageReply";
import { useConversationDraft } from "@/shared/lib/useConversationDraft";
import { featureFlags } from "@/shared/config/features";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { ChatImageBubble } from "@/shared/ui/ChatImageBubble";
import {
  getClipboardImageFiles,
  normalizeClipboardImageFile,
} from "@/shared/lib/clipboardImage";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { markSelfMessageId, markSelfMessageSent } from "@/shared/lib/selfSendGuard";
import { bridgeTranslate } from "@/adapters/sdk/mistoBridge";
import {
  extractPayloadText,
  formatDateDivider,
  formatShortTime,
  getDateKey,
  pickAvatarColor,
  resolveChatAttachmentSeq,
  resolveUserProfiles,
  syncChannelHistory,
  syncCommunityMembersAndOnline,
} from "@/adapters/sdk/mistoSdkSync";
import { resolveChatImageAttachment } from "@/shared/lib/chatImage";
import { useVoiceRoom } from "@/features/voice/model/VoiceRoomProvider";
import type { AiPanelRequest } from "@/shared/state/appAtoms";
import {
  buildAiTurnsFromMessages,
  canReuseLocalChannelMessages,
} from "@/features/ai/aiChannelContext";

export function ChannelWorkspace({
  onOpenReport,
  onOpenAi,
  onOpenManageChannels,
}: {
  onOpenReport: (target: ReportTarget) => void;
  onOpenAi: (request: Omit<AiPanelRequest, "nonce">) => void;
  onOpenManageChannels?: () => void;
}) {
  const { client, user } = useMistoSdk();
  const t = useMistoT();
  const { joinedRoom } = useVoiceRoom();
  const [groups] = useAtom(channelGroupsAtom);
  const [channels, setChannels] = useAtom(channelsAtom);
  const [activeId, setActiveId] = useAtom(activeChannelIdAtom);
  const [activeCosmosKey] = useAtom(activeCosmosKeyAtom);
  const [cosmosList, setCosmosList] = useAtom(cosmosListAtom);
  const [joiningCosmos, setJoiningCosmos] = useState(false);
  const [messages, setMessages] = useAtom(channelMessagesAtom);
  const [messagesOwnerId] = useAtom(channelMessagesOwnerIdAtom);
  const [hasMoreHistory, setHasMoreHistory] = useAtom(channelHasMoreHistoryAtom);
  const [forumPosts] = useAtom(forumPostsAtom);
  const [members, setMembers] = useAtom(cosmosMembersAtom);
  const [roles] = useAtom(rolesAtom);
  const [persona] = useAtom(personaAtom);
  const [profile] = useAtom(profileInfoAtom);
  const [locale] = useAtom(localeAtom);
  const setDrawer = useSetAtom(drawerAtom);
  const setSpaceTab = useSetAtom(activeSpaceTabAtom);
  const setActiveForumChannelId = useSetAtom(activeForumChannelIdAtom);
  const setActiveForumPostId = useSetAtom(activeForumPostIdAtom);
  const setForumReturnTab = useSetAtom(forumReturnTabAtom);
  const setDmPeers = useSetAtom(dmPeersAtom);
  const setActiveDmPeerId = useSetAtom(activeDmPeerIdAtom);
  const setToast = useSetAtom(toastAtom);

  const [chSearch, setChSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [rightRail, setRightRail] = useState<"members" | "posts" | null>(null);
  const [memberSearch, setMemberSearch] = useState("");
  const [debouncedMemberSearch, setDebouncedMemberSearch] = useState("");
  const [searchedRailMembers, setSearchedRailMembers] = useState<CosmosMember[] | null>(null);
  const [railMembersLoading, setRailMembersLoading] = useState(false);
  const [dismissedPostStrip, setDismissedPostStrip] = useState<Record<string, boolean>>({});
  const [safetyBannerVisible, setSafetyBannerVisible] = useState(true);
  const [mobileChannelsOpen, setMobileChannelsOpen] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [selfMuted, setSelfMuted] = useState(false);
  const [channelSpeakOverride, setChannelSpeakOverride] = useState<boolean | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImageFilesRef = useRef<
    Map<string, { file: File; previewUrl: string; channelId: string }>
  >(new Map());
  const localChannelImageUrlsRef = useRef<Map<string, string>>(new Map());
  const msgListRef = useRef<HTMLDivElement | null>(null);
  const msgContentRef = useRef<HTMLDivElement | null>(null);
  const skipAutoScrollRef = useRef(false);
  const prevChannelScrollKeyRef = useRef<string>("");
  const channelStickToBottomUntilRef = useRef<number>(0);
  const stickToBottomRef = useRef<boolean>(true);
  const userScrolledChannelRef = useRef<boolean>(false);
  const hasInitialRenderedForChannelRef = useRef<boolean>(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [remoteSearchHits, setRemoteSearchHits] = useState<
    Array<{ id: string; author: string; text: string; time: string; seq?: number }> | null
  >(null);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [previewMember, setPreviewMember] = useState<CosmosMember | null>(null);
  // 移动端频道列表与成员/帖子侧栏是覆盖层：返回时先收起它们
  useBackLayer(mobileChannelsOpen, () => setMobileChannelsOpen(false), BACK_PRIORITY.overlay);
  useBackLayer(rightRail !== null, () => setRightRail(null), BACK_PRIORITY.overlay);
  const [memberPolicy, setMemberPolicy] = useState<{
    loading: boolean;
    isFriend: boolean;
    allowAddFriend: boolean;
    allowPrivateChat: boolean;
    privateChatReason?: string;
    addingFriend: boolean;
    friendRequested: boolean;
  }>({
    loading: false,
    isFriend: false,
    allowAddFriend: true,
    allowPrivateChat: true,
    addingFriend: false,
    friendRequested: false,
  });
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastChannelMsgId =
    messages.length > 0 ? messages[messages.length - 1]?.id ?? "" : "";

  // 未被用户主动上滑打断前（含异步拉取首屏历史、加密图片解密展开高度），任何消息流内容区高度变化均通过 ResizeObserver 钉死最底部（不触碰外层容器）
  useEffect(() => {
    const contentEl = msgContentRef.current;
    if (!contentEl || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const listEl = msgListRef.current;
      if (!listEl || skipAutoScrollRef.current) return;
      if (stickToBottomRef.current || Date.now() < channelStickToBottomUntilRef.current) {
        listEl.scrollTop = listEl.scrollHeight;
      }
    });
    observer.observe(contentEl);
    return () => observer.disconnect();
  }, [activeCosmosKey, activeId]);

  useEffect(() => {
    const el = msgListRef.current;
    if (!el) return;
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false;
      return;
    }
    const scrollKey = `${activeCosmosKey}:${activeId}`;
    const isEnteringChannel = prevChannelScrollKeyRef.current !== scrollKey;
    if (isEnteringChannel) {
      prevChannelScrollKeyRef.current = scrollKey;
      stickToBottomRef.current = true;
      userScrolledChannelRef.current = false;
      hasInitialRenderedForChannelRef.current = messages.length > 0;
      channelStickToBottomUntilRef.current = Date.now() + 2500;
    }
    const isFirstBatchRender =
      !hasInitialRenderedForChannelRef.current && messages.length > 0;
    if (isFirstBatchRender) {
      hasInitialRenderedForChannelRef.current = true;
      stickToBottomRef.current = true;
      channelStickToBottomUntilRef.current = Date.now() + 2500;
    }
    const shouldSnapInstant =
      isEnteringChannel ||
      isFirstBatchRender ||
      Date.now() < channelStickToBottomUntilRef.current;

    if (shouldSnapInstant) {
      el.scrollTop = el.scrollHeight;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      if (shouldSnapInstant) {
        el.scrollTop = el.scrollHeight;
        raf2 = window.requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      } else if (stickToBottomRef.current) {
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      }
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [activeCosmosKey, activeId, messages.length, lastChannelMsgId]);

  const loadOlderHistory = async () => {
    if (!client || !user || !activeChannel?.id || loadingOlder || !hasMoreHistory) return;
    const seqs = messages.map((m) => m.seq).filter((s): s is number => typeof s === "number" && s > 0);
    const oldestSeq = seqs.length > 0 ? Math.min(...seqs) : 0;
    if (oldestSeq <= 1) {
      setHasMoreHistory(false);
      return;
    }
    const container = msgListRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;
    setLoadingOlder(true);
    try {
      const { messages: older, hasMore } = await syncChannelHistory(
        client,
        activeChannel.id,
        user.userId,
        oldestSeq,
      );
      setHasMoreHistory(hasMore && older.length > 0);
      if (older.length > 0) {
        skipAutoScrollRef.current = true;
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const uniqueOlder = older.filter((m) => !existingIds.has(m.id));
          return [...uniqueOlder, ...prev];
        });
        window.requestAnimationFrame(() => {
          if (container) {
            container.scrollTop = container.scrollHeight - prevScrollHeight;
          }
        });
      }
    } catch (err) {
      notify(err instanceof Error ? `加载历史消息失败：${err.message}` : "加载历史消息失败");
    } finally {
      setLoadingOlder(false);
    }
  };

  const currentUserId = user?.userId ?? "";
  const memberById = useMemo(() => {
    const map = new Map<string, CosmosMember>();
    for (const item of members) {
      map.set(item.id, item);
    }
    return map;
  }, [members]);

  const resolveRoleLabel = (roleCode?: string, fallbackRoleName?: string): string =>
    resolveCommunityRoleName(roles, roleCode, fallbackRoleName);

  const meMember = memberById.get(currentUserId);
  const myName = meMember?.name || user?.nickname || profile.name || currentUserId || "我";
  const myRoleLabel = resolveRoleLabel(meMember?.roleCode ?? persona, meMember?.roleName);
  const senderMeta = {
    author: myName,
    avatar: Array.from(myName.trim())[0] || "我",
    avatarUrl: meMember?.avatarUrl || user?.avatar,
    color: meMember?.color || pickAvatarColor(currentUserId || myName),
    role: myRoleLabel,
  };

  const resolveMessageRoleLabel = (authorId?: string, storedRole?: string): string => {
    if (authorId) {
      const m = memberById.get(authorId);
      if (m) return resolveRoleLabel(m.roleCode, m.roleName);
      if (authorId === currentUserId) return myRoleLabel;
    }
    if (storedRole && storedRole !== "我" && storedRole !== "成员") {
      return storedRole;
    }
    return resolveRoleLabel("member");
  };

  // 点击频道消息的发送者头像/昵称时，复用同一套成员资料卡片弹窗
  const openAuthorPreview = (msg: (typeof messages)[number]) => {
    const authorId = msg.authorId?.trim();
    const matched =
      (authorId ? members.find((item) => item.id === authorId) : undefined) ??
      members.find((item) => item.name === msg.author);
    if (matched) {
      void openMemberPreview(matched);
      return;
    }
    if (!authorId) return;
    void openMemberPreview({
      id: authorId,
      name: msg.author,
      avatar: msg.avatar,
      avatarUrl: msg.avatarUrl,
      color: msg.color,
      roleCode: authorId === currentUserId ? persona : "member",
      roleName: resolveMessageRoleLabel(authorId, msg.role),
    });
  };

  // 点击成员打开名片预览，并按社群设置校验是否允许加好友与私聊
  const openMemberPreview = async (member: CosmosMember) => {
    setPreviewMember(member);
    if (!client || member.id === currentUserId) {
      setMemberPolicy({
        loading: false,
        isFriend: false,
        allowAddFriend: false,
        allowPrivateChat: false,
        addingFriend: false,
        friendRequested: false,
      });
      return;
    }
    setMemberPolicy({
      loading: true,
      isFriend: false,
      allowAddFriend: true,
      allowPrivateChat: true,
      addingFriend: false,
      friendRequested: false,
    });
    const canCheckCmtyMember = Boolean(
      activeCosmosKey && cosmosList.find((c) => c.key === activeCosmosKey)?.joined,
    );
    const [friendRes, dmCheckRes, settingsRes, cmtyMemberRes] = await Promise.allSettled([
      client.contact.checkFriend(member.id),
      activeCosmosKey
        ? client.cmty.checkPrivateChat(activeCosmosKey, member.id)
        : Promise.resolve<{ allowed: boolean; reason?: string }>({ allowed: true }),
      activeCosmosKey ? client.cmty.getSettingsList(activeCosmosKey) : Promise.resolve(null),
      canCheckCmtyMember && activeCosmosKey
        ? client.cmty.getMember(activeCosmosKey, member.id)
        : Promise.resolve(null),
    ]);

    if (
      cmtyMemberRes.status === "fulfilled" &&
      typeof cmtyMemberRes.value?.isOnline === "boolean"
    ) {
      const nextOnline = cmtyMemberRes.value.isOnline;
      setPreviewMember((prev) =>
        prev && prev.id === member.id ? { ...prev, online: nextOnline } : prev,
      );
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id && m.online !== nextOnline ? { ...m, online: nextOnline } : m)),
      );
    }

    const isFriend = friendRes.status === "fulfilled" ? Boolean(friendRes.value) : false;
    let allowAddFriend = true;
    let allowPrivateChat = true;
    let communityPrivateChatOff = false;
    let privateChatReason: string | undefined;

    if (settingsRes.status === "fulfilled" && settingsRes.value?.settings) {
      for (const s of settingsRes.value.settings) {
        const key = (s.settingKey || "").toLowerCase();
        const val = (s.settingValue || "").trim().toLowerCase();
        const isFalse = val === "0" || val === "false" || val === "no";
        if (key.includes("add_friend") && isFalse) allowAddFriend = false;
        if (key.includes("private_chat") && isFalse) {
          allowPrivateChat = false;
          communityPrivateChatOff = true;
        }
      }
    }

    if (dmCheckRes.status === "fulfilled" && dmCheckRes.value) {
      if (!dmCheckRes.value.allowed) {
        allowPrivateChat = false;
        // 服务端 reason 可能是 allow_private_chat=false 这类内部标识，必须先归一化为中文再展示
        privateChatReason = describeMemberDmDenial(dmCheckRes.value.reason, {
          communityPrivateChatOff,
          allowAddFriend,
        });
      }
    }

    if (!allowPrivateChat && !privateChatReason) {
      privateChatReason = describeMemberDmDenial(undefined, {
        communityPrivateChatOff,
        allowAddFriend,
      });
    }

    setMemberPolicy({
      loading: false,
      isFriend,
      allowAddFriend,
      allowPrivateChat: isFriend || allowPrivateChat,
      privateChatReason,
      addingFriend: false,
      friendRequested: false,
    });
  };

  const handleAddMemberFriend = async () => {
    if (!previewMember || !client || !memberPolicy.allowAddFriend) return;
    setMemberPolicy((p) => ({ ...p, addingFriend: true }));
    try {
      await client.contact.addContact({
        targetValue: previewMember.id,
        channel: 10 as never, // AddChannel.CMTY_MEMBER
        message: `来自奇点的 ${myName} 请求添加你为好友`,
      });
      setMemberPolicy((p) => ({ ...p, addingFriend: false, friendRequested: true }));
      notify(`已向 ${previewMember.name} 发送好友申请`);
    } catch (err) {
      setMemberPolicy((p) => ({ ...p, addingFriend: false }));
      notify(err instanceof Error ? `添加好友失败：${err.message}` : "添加好友失败");
    }
  };

  const handleStartMemberDm = () => {
    if (!previewMember) return;
    setDmPeers((prev) => {
      if (prev.some((p) => p.id === previewMember.id)) return prev;
      return [
        {
          id: previewMember.id,
          name: previewMember.name,
          avatar: previewMember.avatar,
          avatarUrl: previewMember.avatarUrl,
          color: previewMember.color,
          // 好友/私聊在线态与社群在线态分属两套权限链路，进入单聊后由 SettingsDrawer 按好友链路单独校准
          online: false,
          unread: 0,
          pinned: false,
          preview: "点击开始 1 对 1 私聊",
          time: "刚刚",
          msgs: [],
        },
        ...prev,
      ];
    });
    setActiveDmPeerId(previewMember.id);
    setPreviewMember(null);
    setDrawer("messages");
  };

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2300);
  };

  // 普通成员视角严格过滤未授权私有频道
  const effectiveRoleCode = meMember?.roleCode || persona;
  const effectiveRoleObj = roles.find(
    (r) => r.code === effectiveRoleCode || r.serverCode === effectiveRoleCode,
  );
  const visibleChannels = channels.filter(
    (c) => canAccessChannel(c, currentUserId, effectiveRoleCode) || canAccessChannel(c, currentUserId, persona),
  );
  // 默认频道只可能是文字频道：activeId 指向的频道对当前用户不可见（如私有频道无授权）时，
  // 回落也要先找文字频道，并同步写回 activeChannelIdAtom，避免展示频道与全局消息加载频道脱节。
  const activeChannel = pickVisibleChannel(visibleChannels, activeId);
  useEffect(() => {
    if (activeChannel && activeId !== activeChannel.id) {
      setActiveId(activeChannel.id);
    }
  }, [activeChannel, activeId, setActiveId]);

  // 未发送的文字与待引用回复都只属于当前频道：切换频道时不会把内容带到别的聊天框，
  // 切回原频道仍可继续编辑。私聊抽屉遵循同一规则。
  const activeChannelKey = activeChannel?.id ?? "";
  const { draft, setDraft } = useConversationDraft(activeChannelKey);
  const [replyTargets, setReplyTargets] = useState<Record<string, ReplyTargetDraft | null>>({});
  const replyTarget = activeChannelKey ? replyTargets[activeChannelKey] ?? null : null;
  const setReplyTarget = (next: ReplyTargetDraft | null) => {
    if (!activeChannelKey) return;
    setReplyTargets((prev) => {
      if ((prev[activeChannelKey] ?? null) === next) return prev;
      const updated = { ...prev };
      if (next) updated[activeChannelKey] = next;
      else delete updated[activeChannelKey];
      return updated;
    });
  };

  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const jumpAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    jumpAbortRef.current?.abort();
    setHighlightedMsgId(null);
  }, [activeChannelKey]);

  useEffect(() => {
    return () => {
      jumpAbortRef.current?.abort();
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const flashAndScrollToChannelMsg = (targetId: string) => {
    channelStickToBottomUntilRef.current = 0;
    stickToBottomRef.current = false;
    userScrolledChannelRef.current = true;
    skipAutoScrollRef.current = true;
    const locateNode = () => {
      const container = msgListRef.current;
      if (!container) return null;
      return (
        Array.from(container.querySelectorAll<HTMLElement>("[data-msg-id]")).find(
          (el) => el.dataset.msgId === targetId || el.dataset.serverMsgId === targetId,
        ) ?? null
      );
    };
    window.requestAnimationFrame(() => {
      const el = locateNode();
      if (el) {
        scrollChildIntoContainerCenter(msgListRef.current, el);
      } else {
        window.requestAnimationFrame(() => {
          scrollChildIntoContainerCenter(msgListRef.current, locateNode());
        });
      }
      setHighlightedMsgId(targetId);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedMsgId((prev) => (prev === targetId ? null : prev));
        highlightTimerRef.current = null;
      }, 2200);
    });
  };

  const jumpToChannelMessage = async (options: {
    replyToId?: string;
    quote?: string | null;
    fromIndex?: number;
  }) => {
    const directHit = findQuotedTargetMessage(messages, options);
    if (directHit) {
      flashAndScrollToChannelMsg(directHit.id);
      return;
    }

    const targetId = options.replyToId?.trim();
    if (!client || !activeChannel || (!targetId && !options.quote?.trim())) {
      notify("未找到被引用的原消息");
      return;
    }

    jumpAbortRef.current?.abort();
    const controller = new AbortController();
    jumpAbortRef.current = controller;

    let workingList = messages;
    let canLoadMore = hasMoreHistory;

    for (let step = 0; step < 6 && canLoadMore && !controller.signal.aborted; step += 1) {
      const seqs = workingList
        .map((m) => m.seq)
        .filter((s): s is number => typeof s === "number" && s > 0);
      const oldestSeq = seqs.length > 0 ? Math.min(...seqs) : 0;
      if (oldestSeq <= 1) {
        canLoadMore = false;
        setHasMoreHistory(false);
        break;
      }

      try {
        const res = await syncChannelHistory(client, activeChannel.id, currentUserId, oldestSeq);
        if (controller.signal.aborted) return;
        const older = res.messages;
        canLoadMore = Boolean(res.hasMore && older.length > 0);
        setHasMoreHistory(canLoadMore);
        if (older.length === 0) break;

        const existingIds = new Set(workingList.map((m) => m.id));
        const uniqueOlder = older.filter((m) => !existingIds.has(m.id));
        if (uniqueOlder.length === 0) break;

        workingList = [...uniqueOlder, ...workingList];
        skipAutoScrollRef.current = true;
        setMessages((prev) => {
          const prevIds = new Set(prev.map((m) => m.id));
          const toPrepend = uniqueOlder.filter((m) => !prevIds.has(m.id));
          return toPrepend.length > 0 ? [...toPrepend, ...prev] : prev;
        });

        if (res.missingProfileIds && res.missingProfileIds.length > 0) {
          void resolveUserProfiles(client, res.missingProfileIds).then((profileMap) => {
            if (profileMap.size === 0 || controller.signal.aborted) return;
            setMessages((prev) =>
              prev.map((m) => {
                if (!m.authorId || !profileMap.has(m.authorId)) return m;
                const p = profileMap.get(m.authorId)!;
                const nextName = p.nickname || m.author;
                return {
                  ...m,
                  author: nextName,
                  avatar: Array.from(nextName.trim())[0] || m.avatar,
                  avatarUrl: p.avatar || m.avatarUrl,
                };
              }),
            );
          });
        }

        const loadedHit = findQuotedTargetMessage(workingList, {
          replyToId: targetId,
          quote: options.quote,
        });
        if (loadedHit) {
          flashAndScrollToChannelMsg(loadedHit.id);
          return;
        }
      } catch {
        break;
      }
    }

    if (!controller.signal.aborted) {
      notify("未找到被引用的原消息（可能已被删除或过于久远）");
    }
  };

  // 拉取当前用户在社群内的个人禁言状态
  useEffect(() => {
    if (!client || !activeCosmosKey || !currentUserId) {
      setSelfMuted(false);
      return;
    }
    let cancelled = false;
    void client.cmty
      .getMember(activeCosmosKey, currentUserId)
      .then((m) => {
        if (!cancelled) setSelfMuted(Boolean(m.isMuted));
      })
      .catch(() => {
        if (!cancelled) setSelfMuted(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, activeCosmosKey, currentUserId]);

  // 拉取当前频道的角色级权限覆盖（post_in_readonly）
  useEffect(() => {
    if (!client || !activeChannel?.id || effectiveRoleCode === "owner" || effectiveRoleCode === "cmty_owner") {
      setChannelSpeakOverride(null);
      return;
    }
    let cancelled = false;
    const roleKeys = new Set(
      [effectiveRoleCode, effectiveRoleObj?.serverCode, persona].filter(Boolean) as string[],
    );
    void client.cmch
      .getPermissions(activeChannel.id)
      .then((overlay) => {
        if (cancelled) return;
        const matchedCfg = (overlay.roleConfigs ?? []).find((rc) => roleKeys.has(rc.roleCode));
        if (!matchedCfg) {
          setChannelSpeakOverride(null);
          return;
        }
        const perm = (matchedCfg.permissions ?? []).find(
          (p) => p.permissionKey === "post_in_readonly",
        );
        setChannelSpeakOverride(perm ? perm.defaultEnabled !== false : null);
      })
      .catch(() => {
        if (!cancelled) setChannelSpeakOverride(null);
      });
    return () => {
      cancelled = true;
    };
  }, [client, activeChannel?.id, effectiveRoleCode, effectiveRoleObj?.serverCode, persona]);

  const currentCosmos = cosmosList.find((c) => c.key === activeCosmosKey) ?? null;
  const isGuest = Boolean(currentCosmos && !currentCosmos.joined);

  useEffect(() => {
    setMemberSearch("");
    setDebouncedMemberSearch("");
    setSearchedRailMembers(null);
  }, [activeCosmosKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedMemberSearch(memberSearch.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [memberSearch]);

  // 打开右侧成员栏或输入搜索词时，走 CMTY 单次边界校准（onlineCount + listMembers(onlineFirst)），零定时轮询
  useEffect(() => {
    if (rightRail !== "members") return;
    if (!client || !activeCosmosKey || isGuest) {
      setSearchedRailMembers(null);
      return;
    }

    let cancelled = false;
    const runRefresh = async () => {
      setRailMembersLoading(true);
      try {
        const snap = await syncCommunityMembersAndOnline(client, activeCosmosKey, {
          keyword: debouncedMemberSearch || undefined,
          pageSize: 100,
        });
        if (cancelled) return;
        if (typeof snap.onlineCount === "number") {
          setCosmosList((prev) =>
            prev.map((c) => (c.key === activeCosmosKey ? { ...c, online: snap.onlineCount! } : c)),
          );
        }
        if (debouncedMemberSearch) {
          setSearchedRailMembers(snap.members ?? []);
        } else {
          setSearchedRailMembers(null);
          if (snap.members) {
            setMembers(snap.members);
          }
        }
      } finally {
        if (!cancelled) setRailMembersLoading(false);
      }
    };

    void runRefresh();

    // 搜索过滤态下同步监听 member:changed（1s 防抖）；无过滤词时全局 mistoSdkSync 已统一防抖更新 cosmosMembersAtom
    if (!debouncedMemberSearch) {
      return () => {
        cancelled = true;
      };
    }

    const debouncer = createCommunityMemberChangeDebouncer(1000);
    const onMemberChanged = (event: { communityId?: string }) => {
      if (event?.communityId === activeCosmosKey) {
        debouncer.schedule(activeCosmosKey, () => {
          if (!cancelled) void runRefresh();
        });
      }
    };
    client.cmty.on("member:changed", onMemberChanged);
    return () => {
      cancelled = true;
      debouncer.cancelAll();
      client.cmty.off("member:changed", onMemberChanged);
    };
  }, [
    rightRail,
    client,
    activeCosmosKey,
    isGuest,
    debouncedMemberSearch,
    setCosmosList,
    setMembers,
  ]);

  const displayedRailMembers = useMemo(() => {
    if (debouncedMemberSearch) {
      if (searchedRailMembers !== null) return searchedRailMembers;
      const needle = debouncedMemberSearch.toLowerCase();
      return members.filter(
        (m) => m.name.toLowerCase().includes(needle) || m.id.toLowerCase().includes(needle),
      );
    }
    return members;
  }, [debouncedMemberSearch, members, searchedRailMembers]);

  const railPresenceGroups = useMemo(
    () => partitionMembersByPresence(displayedRailMembers),
    [displayedRailMembers],
  );
  const totalCosmosOnline = currentCosmos?.joined
    ? Math.max(0, currentCosmos.online || railPresenceGroups.online.length)
    : railPresenceGroups.online.length;

  const handleJoinCurrentCosmos = async () => {
    if (!currentCosmos || joiningCosmos) return;
    setJoiningCosmos(true);
    try {
      if (client) {
        await client.cmty.join({ communityId: currentCosmos.key });
        if (currentCosmos.accessRule === "apply") {
          notify("已提交入群申请，等待管理员审核");
          return;
        }
      }
      setCosmosList((prev) =>
        prev.map((c) =>
          c.key === currentCosmos.key ? { ...c, joined: true, members: c.members + 1 } : c,
        ),
      );
      if (client && activeChannel?.id) {
        await client.cmch.enterChannel(activeChannel.id).catch(() => {});
      }
      notify(`已加入「${currentCosmos.name}」，现在可以自由发言了`);
    } catch (err) {
      notify(err instanceof Error ? `加入社群失败：${err.message}` : "加入社群失败");
    } finally {
      setJoiningCosmos(false);
    }
  };

  const roleCanSpeakBase = activeChannel
    ? canSpeakInChannel(activeChannel, effectiveRoleCode, roles) ||
      canSpeakInChannel(activeChannel, persona, roles)
    : false;
  const roleCanSpeak =
    activeChannel?.speakMode === "admin_only" && channelSpeakOverride !== null
      ? channelSpeakOverride
      : roleCanSpeakBase;
  const canSpeak = Boolean(activeChannel) && !isGuest && !selfMuted && roleCanSpeak;
  const speakBlockReason = !activeChannel
    ? null
    : isGuest
      ? "当前以访客身份浏览公开频道，加入社群后即可发言"
      : selfMuted
        ? "你当前已被社群禁言，暂时无法发言"
        : !roleCanSpeak
          ? `当前身份「${myRoleLabel}」在禁言频道不可发言`
          : null;
  const canModPosts =
    hasPermission(effectiveRoleCode, "manage_posts", roles) ||
    hasPermission(persona, "manage_posts", roles);
  const canModChannels =
    hasPermission(effectiveRoleCode, "manage_channels", roles) ||
    hasPermission(persona, "manage_channels", roles);

  const handleSendImage = async (file: File, retryLocalId?: string) => {
    if (!canSpeak || !client || !activeChannel?.id) return;
    const targetChannelId = activeChannel.id;
    const localId =
      retryLocalId || `img_local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const existing = pendingImageFilesRef.current.get(localId);
    const previewUrl = existing?.previewUrl || URL.createObjectURL(file);
    localChannelImageUrlsRef.current.set(localId, previewUrl);
    pendingImageFilesRef.current.set(localId, { file, previewUrl, channelId: targetChannelId });

    setMessages((prev) => {
      const exists = prev.some((m) => m.id === localId);
      if (exists) {
        return prev.map((m) =>
          m.id === localId ? { ...m, status: "sending" as const, errorText: undefined } : m,
        );
      }
      return [
        ...prev,
        {
          id: localId,
          sentAtMs: Date.now(),
          authorId: currentUserId || undefined,
          author: senderMeta.author,
          avatar: senderMeta.avatar,
          avatarUrl: senderMeta.avatarUrl,
          color: senderMeta.color,
          role: senderMeta.role,
          time: "刚刚",
          text: "[图片]",
          imageUrl: previewUrl,
          isImage: true,
          status: "sending" as const,
        },
      ];
    });

    setUploadingImg(true);
    try {
      // 频道图片统一走 SDK 标准 IMAGE 消息（AES-256-GCM 加密 + CMCH 归类），不再用 TEXT Markdown 夹带私有图片。
      const res = await client.message.sendImage({
        to: targetChannelId,
        conversationId: targetChannelId,
        conversationType: 4 as never,
        file,
        ...(file.name ? { fileName: file.name } : {}),
        ...(file.type ? { mimeType: file.type } : {}),
      });
      markSelfMessageSent(targetChannelId);
      markSelfMessageId(res.serverMsgId);
      markSelfMessageId(res.clientMsgId);
      // 本端刚发出的图片消息即视为已读：把游标推进到该 seq，避免自发消息计入未读（服务端 markRead 幂等单调）。
      const imgSentSeq = res.conversationSeq ?? 0;
      void client.cmch
        .markRead(targetChannelId, imgSentSeq > 0 ? imgSentSeq : undefined)
        .catch(() => {});
      const serverId = res.serverMsgId || res.clientMsgId || localId;
      localChannelImageUrlsRef.current.set(serverId, previewUrl);
      if (res.serverMsgId) {
        localChannelImageUrlsRef.current.set(res.serverMsgId, previewUrl);
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === localId
            ? {
                ...m,
                id: serverId,
                serverMsgId: res.serverMsgId,
                seq: res.conversationSeq ?? m.seq,
                text: "[图片]",
                imageUrl: previewUrl,
                isImage: true,
                status: undefined,
                errorText: undefined,
              }
            : m,
        ),
      );
      pendingImageFilesRef.current.delete(localId);
    } catch (err) {
      const reason = err instanceof Error ? err.message : "图片上传或发送失败";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === localId ? { ...m, status: "failed" as const, errorText: reason } : m,
        ),
      );
      window.requestAnimationFrame(() => {
        const el = msgListRef.current;
        if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 420) {
          el.scrollTop = el.scrollHeight;
        }
      });
      notify(`图片发送失败：${reason}`);
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSend = async (
    retryMsgId?: string,
    retryText?: string,
    retryQuote?: string | null,
    retryReplyToId?: string,
  ) => {
    if (!canSpeak) {
      if (speakBlockReason) notify(speakBlockReason);
      return;
    }
    const text = (retryText ?? draft).trim();
    if (!text) return;
    const draftReply = retryMsgId ? null : replyTarget;
    const activeQuote = retryMsgId
      ? (retryQuote ?? null)
      : draftReply
        ? formatReplyQuoteLabel(draftReply.author, draftReply.preview)
        : null;
    const activeReplyToId = retryMsgId
      ? retryReplyToId
      : draftReply?.serverMsgId || draftReply?.id;
    const activeRefServerId =
      retryMsgId
        ? retryReplyToId && !retryReplyToId.startsWith("m_local_") && !retryReplyToId.startsWith("cm_")
          ? retryReplyToId
          : undefined
        : draftReply?.serverMsgId;
    const activeRefMsgType = draftReply?.messageType ?? 0;
    const composedText = activeQuote ? `> ${activeQuote}\n${text}` : text;
    const localId = retryMsgId || `m_local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (!retryMsgId) {
      setDraft("");
      setReplyTarget(null);
    }
    stickToBottomRef.current = true;

    setMessages((prev) => {
      const exists = prev.some((m) => m.id === localId);
      if (exists) {
        return prev.map((m) =>
          m.id === localId ? { ...m, status: "sending" as const, errorText: undefined } : m,
        );
      }
      return [
        ...prev,
        {
          id: localId,
          sentAtMs: Date.now(),
          authorId: user?.userId,
          author: senderMeta.author,
          avatar: senderMeta.avatar,
          avatarUrl: senderMeta.avatarUrl,
          color: senderMeta.color,
          role: senderMeta.role,
          time: "刚刚",
          text,
          quote: activeQuote,
          replyToId: activeReplyToId,
          status: client && activeChannel ? ("sending" as const) : undefined,
        },
      ];
    });

    if (client && activeChannel) {
      markSelfMessageSent(activeChannel.id);
      try {
        const ack = activeQuote && activeRefServerId
          ? await client.message.reply({
              to: activeChannel.id,
              conversationType: REPLY_CONV_TYPE_CHANNEL,
              referenced: {
                serverMsgId: activeRefServerId,
                messageType: activeRefMsgType,
                previewContent: activeQuote,
              },
              content: {
                to: activeChannel.id,
                content: text,
                conversationType: REPLY_CONV_TYPE_CHANNEL,
              },
            })
          : await client.cmch.sendTextMessage(activeChannel.id, composedText);
        markSelfMessageSent(activeChannel.id);
        markSelfMessageId(ack.serverMsgId);
        markSelfMessageId(ack.clientMsgId);
        // 本端刚发出的消息即视为已读：把游标推进到该 seq，避免自发消息计入未读（服务端 markRead 幂等单调）。
        const textSentSeq = ack.conversationSeq ?? 0;
        void client.cmch
          .markRead(activeChannel.id, textSentSeq > 0 ? textSentSeq : undefined)
          .catch(() => {});
        setMessages((prev) =>
          prev.map((m) =>
            m.id === localId
              ? {
                  ...m,
                  id: ack.serverMsgId || localId,
                  serverMsgId: ack.serverMsgId,
                  seq: textSentSeq > 0 ? textSentSeq : m.seq,
                  status: undefined,
                  errorText: undefined,
                }
              : m,
          ),
        );
      } catch (err) {
        const detail =
          err instanceof Error && err.message
            ? err.message
            : typeof err === "object" && err !== null && "message" in err
              ? String((err as { message?: unknown }).message ?? "")
              : "频道消息发送失败";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === localId
              ? { ...m, status: "failed" as const, errorText: detail || "发送失败" }
              : m,
          ),
        );
        notify(`发送失败：${detail || "频道消息发送失败"}`);
      }
    }
  };

  const handleTranslate = async (msgId: string) => {
    const target = messages.find((m) => m.id === msgId);
    if (!target) return;
    if (target.translation) {
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, hideTrans: !m.hideTrans } : m)),
      );
      return;
    }
    try {
      const translated = await bridgeTranslate(client, target.text, locale);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, translation: translated, hideTrans: false } : m,
        ),
      );
    } catch (err) {
      const detail =
        err instanceof Error
          ? err.message
          : typeof err === "object" && err !== null && "message" in err
            ? String((err as { message?: unknown }).message ?? "")
            : "";
      notify(detail ? `翻译失败：${detail}` : "翻译服务暂不可用");
    }
  };

  // 接入 @astro/sdk 1.1.5 服务端频道历史消息检索（cmch.searchMessages），带防抖与 AbortController 取消
  useEffect(() => {
    const q = searchQuery.trim();
    if (!searchOpen || !q || !client || !activeId) {
      setRemoteSearchHits(null);
      setSearchingRemote(false);
      return;
    }
    const ctrl = new AbortController();
    setSearchingRemote(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const res = await client.cmch.searchMessages(
            activeId,
            { keyword: q, limit: 30 },
            { signal: ctrl.signal, timeoutMs: 8000 },
          );
          if (ctrl.signal.aborted) return;
          const rows = res.messages ?? [];
          const missingIds = rows
            .map((r) => r.from)
            .filter(
              (id): id is string =>
                Boolean(id) && !members.some((m) => m.id === id) && id !== user?.userId,
            );
          const profileMap =
            missingIds.length > 0
              ? await resolveUserProfiles(client, missingIds).catch(() => new Map())
              : new Map();
          if (ctrl.signal.aborted) return;
          setRemoteSearchHits(
            rows.map((r, idx) => {
              const fromId = r.from || "";
              const member = members.find((m) => m.id === fromId);
              const resolved = profileMap.get(fromId);
              const author =
                user && fromId === user.userId
                  ? profile.name || user.nickname || "我"
                  : member?.name || resolved?.nickname || r.nick || fromId || "成员";
              const ts = r.sendTime || Date.now();
              return {
                id: r.serverMsgId || r.clientMsgId || `search_${r.seq}_${idx}`,
                author,
                text: extractPayloadText(r.payload as Record<string, unknown> | undefined, "[非文本消息]"),
                time: formatShortTime(ts),
                seq: r.seq,
              };
            }),
          );
        } catch {
          if (!ctrl.signal.aborted) {
            setRemoteSearchHits(null);
          }
        } finally {
          if (!ctrl.signal.aborted) {
            setSearchingRemote(false);
          }
        }
      })();
    }, 280);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [searchOpen, searchQuery, client, activeId, members, profile.name, user?.nickname, user?.userId]);

  const localSearchHits = messages.filter(
    (m) =>
      !m.recalled &&
      !m.isImage &&
      (!searchQuery.trim() ||
        m.text.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.author.toLowerCase().includes(searchQuery.toLowerCase())),
  );
  const searchHits =
    searchQuery.trim() && remoteSearchHits !== null ? remoteSearchHits : localSearchHits;

  const channelDirectoryContent = (
    <>
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={chSearch}
          onChange={(e) => setChSearch(e.target.value)}
          placeholder={t.channel.filterPlaceholder}
          className="min-w-0 flex-1 h-8 px-3 rounded-[9px] text-xs outline-none bg-[var(--e-surface)]/85 border border-[var(--e-border)] text-[var(--e-ink)] transition focus:bg-[var(--e-surface)] focus:border-[var(--e-accent)]/45"
        />
        {canModChannels && onOpenManageChannels && (
          <button
            type="button"
            onClick={() => {
              setMobileChannelsOpen(false);
              onOpenManageChannels();
            }}
            title={t.channel.manageChannelsTitle}
            aria-label={t.channel.manageChannelsTitle}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface)]/85 text-[var(--e-muted)] transition hover:bg-[var(--e-surface)] hover:border-[var(--e-accent)]/50 hover:text-[var(--e-accent)]"
          >
            <Settings2 size={14} />
          </button>
        )}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto pr-1">
        {groups.map((g) => {
          const list = visibleChannels.filter(
            (c) =>
              c.groupId === g.id &&
              (!chSearch.trim() || c.name.toLowerCase().includes(chSearch.toLowerCase())),
          );
          if (chSearch.trim() && list.length === 0) return null;
          const isCollapsed = !chSearch.trim() && Boolean(collapsed[g.id]);
          return (
            <div key={g.id} className="space-y-0.5">
              <button
                type="button"
                onClick={() => setCollapsed((prev) => ({ ...prev, [g.id]: !prev[g.id] }))}
                className="w-full px-2 py-1 text-[11px] font-medium text-[var(--e-muted)] flex items-center justify-between cursor-pointer rounded-md hover:bg-[var(--e-hover)]"
              >
                <span className="flex items-center gap-1 min-w-0">
                  {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <span className="truncate">{g.name}</span>
                </span>
                <span className="tabular-nums shrink-0">{list.length}</span>
              </button>
              {!isCollapsed &&
                (list.length === 0 ? (
                  <div className="px-3 py-1 text-[11px] text-[var(--e-muted)]/70">暂无频道</div>
                ) : (
                  list.map((ch) => {
                    const active = activeChannel?.id === ch.id;
                    const unread = !active ? (ch.unread ?? 0) : 0;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setActiveId(ch.id);
                          setMobileChannelsOpen(false);
                          if (ch.channelType === "voice") {
                            setSpaceTab("voice");
                          }
                        }}
                        className={`w-full h-9 md:h-8 px-2.5 rounded-[9px] text-left text-[13px] flex items-center gap-2 cursor-pointer transition ${
                          active
                            ? "bg-[var(--e-surface)] text-[var(--e-accent)] font-semibold shadow-[0_1px_3px_rgba(18,24,56,0.06)] ring-1 ring-[var(--e-accent)]/16"
                            : unread > 0
                              ? "text-[var(--e-ink)] font-semibold hover:bg-[var(--e-surface)]/65"
                              : "text-[var(--e-ink2)] hover:bg-[var(--e-surface)]/60"
                        }`}
                      >
                        <span className="opacity-70 shrink-0">
                          {ch.channelType === "voice" ? (
                            <Mic size={13} />
                          ) : ch.isPrivate ? (
                            <Lock size={13} />
                          ) : (
                            <Hash size={13} />
                          )}
                        </span>
                        <span className="flex-1 truncate">{ch.name}</span>
                        {unread > 0 && (
                          <span className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--e-danger)] px-1 text-[10px] font-semibold tabular-nums text-white">
                            {unread > 99 ? "99+" : unread}
                          </span>
                        )}
                        {ch.channelType === "voice" && joinedRoom?.channelId === ch.id ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--e-success-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-success)]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--e-online)]" />
                            通话中
                          </span>
                        ) : ch.channelType === "voice" && (ch.voiceOnlineCount ?? 0) > 0 ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--e-success-soft)] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[var(--e-success)]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--e-online)]" />
                            {ch.voiceOnlineCount} 人
                          </span>
                        ) : null}
                        {ch.speakMode === "admin_only" && (
                          <span
                            title="全员禁言中（仅管理员可发言）"
                            className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[rgba(217,119,6,0.12)] px-1.5 py-0.5 text-[10px] font-medium text-[#b45309]"
                          >
                            <VolumeX size={10} />
                            <span>禁言</span>
                          </span>
                        )}
                      </button>
                    );
                  })
                ))}
            </div>
          );
        })}

        {(() => {
          const groupIds = new Set(groups.map((g) => g.id));
          const ungrouped = visibleChannels.filter(
            (c) =>
              !groupIds.has(c.groupId) &&
              (!chSearch.trim() || c.name.toLowerCase().includes(chSearch.toLowerCase())),
          );
          if (ungrouped.length === 0) return null;
          return (
            <div className="space-y-0.5">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--e-muted)] flex items-center justify-between">
                <span>未分组频道</span>
                <span className="tabular-nums">{ungrouped.length}</span>
              </div>
              {ungrouped.map((ch) => {
                const active = activeChannel?.id === ch.id;
                const unread = !active ? (ch.unread ?? 0) : 0;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setActiveId(ch.id);
                      setMobileChannelsOpen(false);
                    }}
                    className={`w-full h-9 md:h-8 px-2.5 rounded-[9px] text-left text-[13px] flex items-center gap-2 cursor-pointer transition ${
                      active
                        ? "bg-[var(--e-surface)] text-[var(--e-accent)] font-semibold shadow-[0_1px_3px_rgba(18,24,56,0.06)] ring-1 ring-[var(--e-accent)]/16"
                        : unread > 0
                          ? "text-[var(--e-ink)] font-semibold hover:bg-[var(--e-surface)]/65"
                          : "text-[var(--e-ink2)] hover:bg-[var(--e-surface)]/60"
                    }`}
                  >
                    <span className="opacity-70 shrink-0">
                      {ch.isPrivate ? <Lock size={13} /> : <Hash size={13} />}
                    </span>
                    <span className="flex-1 truncate">{ch.name}</span>
                    {unread > 0 && (
                      <span className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--e-danger)] px-1 text-[10px] font-semibold tabular-nums text-white">
                        {unread > 99 ? "99+" : unread}
                      </span>
                    )}
                    {ch.speakMode === "admin_only" && (
                      <span
                        title="全员禁言中（仅管理员可发言）"
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[rgba(217,119,6,0.12)] px-1.5 py-0.5 text-[10px] font-medium text-[#b45309]"
                      >
                        <VolumeX size={10} />
                        <span>禁言</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })()}
      </div>
    </>
  );

  return (
    <section className="flex-1 h-full max-w-[1600px] w-full mx-auto px-0 py-0 md:px-6 md:py-4 flex gap-4 xl:gap-5 min-h-0 overflow-hidden">
      {/* 移动端左侧滑出频道抽屉 */}
      {mobileChannelsOpen && (
        <div className="fixed inset-0 z-[60] flex md:hidden">
          <div
            className="fixed inset-0 bg-[rgba(15,18,30,0.32)] backdrop-blur-[4px]"
            onClick={() => setMobileChannelsOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[min(82vw,288px)] flex-col gap-2.5 border-r border-[var(--e-border-strong)] bg-[var(--e-surface)] p-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] pb-[max(0.875rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="flex items-center justify-between pb-1">
              <span className="text-[13px] font-semibold text-[var(--e-ink)]">频道列表</span>
              <button
                type="button"
                aria-label="关闭频道列表"
                onClick={() => setMobileChannelsOpen(false)}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--e-muted)] hover:bg-[var(--e-hover)] hover:text-[var(--e-ink)]"
              >
                <X size={15} />
              </button>
            </div>
            {channelDirectoryContent}
          </aside>
        </div>
      )}

      {/* 桌面端左侧可搜索、可折叠分组频道目录（半透明磨砂次级舱体，与主聊天卡形成立体双层落差） */}
      <aside className="w-[222px] xl:w-[240px] 2xl:w-[258px] shrink-0 hidden md:flex flex-col min-h-0 gap-3 rounded-[20px] border border-[var(--e-border)] bg-[var(--e-rail-glass)] p-3 backdrop-blur-xl shadow-[var(--e-rail-shadow)]">
        {channelDirectoryContent}
      </aside>

      {/* 中间频道主聊天卡 */}
      <div className="flex-1 min-w-0 min-h-0 rounded-none md:rounded-[20px] bg-[var(--e-glass)] backdrop-blur-xl border-0 md:border md:border-[var(--e-border)] shadow-none md:shadow-[var(--e-shadow)] flex flex-col overflow-hidden">
        <div className="px-3 sm:px-6 py-2.5 sm:py-3.5 border-b border-[var(--e-border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileChannelsOpen(true)}
              aria-label="展开频道列表"
              className="inline-flex md:hidden h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--e-border)] bg-[var(--e-surface)] text-[var(--e-ink2)]"
            >
              <Menu size={15} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <span className="text-[var(--e-muted)] shrink-0">
                  {activeChannel?.isPrivate ? <Lock size={14} /> : <Hash size={14} />}
                </span>
                <span className="font-semibold text-[14.5px] sm:text-[15px] truncate">
                  {activeChannel?.name ?? "频道"}
                </span>
                {activeChannel?.isPrivate && (
                  <span className="hidden sm:inline text-[10px] px-2 py-0.5 rounded-full font-medium bg-[var(--e-active)] text-[var(--e-accent)] shrink-0">
                    私有 · {activeChannel.access.length} 条授权
                  </span>
                )}
                {activeChannel?.speakMode === "admin_only" && (
                  <span
                    title="当前频道已开启全员禁言，仅管理员可发言"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[rgba(217,119,6,0.14)] px-2 py-0.5 text-[10.5px] font-semibold text-[#b45309]"
                  >
                    <VolumeX size={11} />
                    <span>全员禁言中</span>
                  </span>
                )}
              </div>
              {activeChannel?.description && (
                <p className="mt-0.5 truncate text-[11px] sm:text-[11.5px] text-[var(--e-muted)]">
                  {activeChannel.description}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <Button
              size="sm"
              variant="glass"
              aria-label={t.channel.search}
              onClick={() => setSearchOpen(true)}
              className="px-2 sm:px-2.5"
            >
              <Search size={13} />
              <span className="hidden sm:inline">{t.channel.search}</span>
            </Button>
            {featureFlags.enableAi && (
              <Button
                size="sm"
                variant="ai"
                aria-label={canModPosts ? t.channel.chatToPost : t.channel.aiSummary}
                onClick={() => {
                  const targetChId = activeChannel?.id ?? "";
                  const targetChName = activeChannel?.name ?? "";
                  const verified = canReuseLocalChannelMessages(targetChId, messagesOwnerId);
                  onOpenAi({
                    mode: canModPosts ? "chatToPost" : "summarize",
                    prompt: canModPosts
                      ? `把【#${targetChName || "当前频道"}】频道刚才的精华讨论整理成干货帖草稿`
                      : `帮我总结【#${targetChName || "当前频道"}】频道刚才聊了啥`,
                    cmtyId: activeCosmosKey || undefined,
                    channelId: targetChId || undefined,
                    channelName: targetChName || undefined,
                    ...(verified
                      ? {
                          recentTurns: buildAiTurnsFromMessages(messages),
                          turnsVerified: true,
                        }
                      : {}),
                  });
                }}
                className="px-2 sm:px-2.5"
              >
                <Sparkles size={13} />
                <span className="hidden sm:inline">
                  {canModPosts ? t.channel.chatToPost : t.channel.aiSummary}
                </span>
              </Button>
            )}
            {(activeChannel?.articleEnabled ||
              forumPosts.some((p) => p.channelId === activeChannel?.id)) && (
              <Button
                size="sm"
                variant={rightRail === "posts" ? "soft" : "glass"}
                aria-label={t.channel.posts}
                onClick={() => setRightRail((v) => (v === "posts" ? null : "posts"))}
                className="px-2 sm:px-2.5"
              >
                <FileText size={13} />
                <span className="hidden sm:inline">
                  {t.channel.posts}
                  {(() => {
                    const cnt = forumPosts.filter((p) => p.channelId === activeChannel?.id).length;
                    return cnt > 0 ? ` ${cnt}` : "";
                  })()}
                </span>
              </Button>
            )}
            <Button
              size="sm"
              variant={rightRail === "members" ? "soft" : "glass"}
              aria-label={t.channel.members}
              onClick={() => setRightRail((v) => (v === "members" ? null : "members"))}
              className="px-2 sm:px-2.5"
            >
              <Users size={13} />
              <span className="hidden sm:inline">{t.channel.members}</span>
              {currentCosmos?.joined && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--e-success-soft)] px-1.5 py-0.2 text-[10.5px] font-semibold tabular-nums text-[var(--e-success)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--e-online)]" />
                  {totalCosmosOnline}
                </span>
              )}
            </Button>
          </div>
        </div>

        {/* 会话内一行可折叠「本频道帖子速览条」（Slack Canvas / 飞书置顶文档风格） */}
        {(() => {
          const chId = activeChannel?.id;
          if (!chId || dismissedPostStrip[chId]) return null;
          const chPosts = forumPosts
            .filter((p) => p.channelId === chId)
            .slice()
            .sort((a, b) => Number(b.pinned) - Number(a.pinned));
          if (chPosts.length === 0) return null;
          const topPosts = chPosts.slice(0, 2);
          return (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--e-border)] bg-[var(--e-surface-soft)]/75 px-5 py-2 text-[12px]">
              <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--e-accent)]" />
                <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
                  {topPosts.map((post) => (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => {
                        setActiveForumChannelId(chId);
                        setActiveForumPostId(post.id);
                        setForumReturnTab("channel");
                        setSpaceTab("forum");
                      }}
                      className="inline-flex max-w-[260px] cursor-pointer items-center gap-1 truncate rounded-full border border-[var(--e-border)] bg-[var(--e-surface)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--e-ink)] transition hover:border-[var(--e-accent)]/50 hover:text-[var(--e-accent)]"
                    >
                      {post.pinned && <Pin className="h-2.5 w-2.5 shrink-0 text-[var(--e-accent)]" />}
                      <span className="truncate">{post.title}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRightRail("posts")}
                  className="cursor-pointer text-[11.5px] font-medium text-[var(--e-accent)] hover:underline"
                >
                  全部 {chPosts.length} 篇
                </button>
                <button
                  type="button"
                  aria-label="收起本频道帖子提示条"
                  onClick={() =>
                    setDismissedPostStrip((prev) => ({ ...prev, [chId]: true }))
                  }
                  className="cursor-pointer text-[var(--e-muted)] hover:text-[var(--e-ink)]"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          );
        })()}

        {/* 频道全员禁言状态提示条（对全体成员与管理员均显式展示） */}
        {activeChannel?.speakMode === "admin_only" && (
          <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-2 border-b border-[rgba(217,119,6,0.22)] bg-[rgba(217,119,6,0.09)] text-[11.5px] text-[#b45309]">
            <div className="flex min-w-0 items-center gap-1.5 font-medium">
              <VolumeX size={13} className="shrink-0" />
              <span className="truncate">
                当前频道已开启全员禁言，仅管理员可发言
              </span>
            </div>
            {canModChannels && (
              <button
                type="button"
                onClick={async () => {
                  const targetChId = activeChannel.id;
                  if (client) {
                    try {
                      await client.cmch.updateChannel(targetChId, { muteAll: false });
                    } catch (err) {
                      notify(err instanceof Error ? `解除失败：${err.message}` : "解除频道禁言失败");
                      return;
                    }
                  }
                  setChannels((prev) =>
                    prev.map((c) => (c.id === targetChId ? { ...c, speakMode: "all" } : c)),
                  );
                  notify(`已解除 #${activeChannel.name} 全员禁言`);
                }}
                className="shrink-0 cursor-pointer rounded-full border border-[rgba(217,119,6,0.35)] bg-[var(--e-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[#b45309] transition hover:bg-[rgba(217,119,6,0.12)]"
              >
                解除禁言
              </button>
            )}
          </div>
        )}

        {/* 固定在消息流上方的安全提示条（可随时关闭，无需上翻历史消息） */}
        {safetyBannerVisible && (
          <div className="shrink-0 flex items-center justify-between gap-2 px-5 py-2 border-b border-[rgba(217,119,6,0.16)] bg-[rgba(217,119,6,0.07)] text-[11.5px] text-[var(--e-ink2)]">
            <div className="flex min-w-0 items-center gap-1.5">
              <strong className="shrink-0 text-[var(--e-amber)]">{t.channel.safetyLabel}</strong>
              <span className="truncate">{t.channel.safetyText}</span>
            </div>
            <button
              type="button"
              aria-label="关闭安全提示"
              onClick={() => setSafetyBannerVisible(false)}
              className="shrink-0 cursor-pointer rounded p-0.5 text-[var(--e-muted)] transition hover:bg-[rgba(217,119,6,0.12)] hover:text-[var(--e-ink)]"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* 消息流 */}
        <div
          ref={msgListRef}
          onWheel={(e) => {
            userScrolledChannelRef.current = true;
            if (e.deltaY < 0) {
              channelStickToBottomUntilRef.current = 0;
            }
          }}
          onTouchStart={() => {
            userScrolledChannelRef.current = true;
            channelStickToBottomUntilRef.current = 0;
          }}
          onPointerDown={() => {
            userScrolledChannelRef.current = true;
            channelStickToBottomUntilRef.current = 0;
          }}
          onScroll={(e) => {
            const target = e.currentTarget;
            if (userScrolledChannelRef.current) {
              stickToBottomRef.current =
                target.scrollHeight - target.scrollTop - target.clientHeight <= 56;
            }
            if (!userScrolledChannelRef.current || Date.now() < channelStickToBottomUntilRef.current) {
              return;
            }
            if (target.scrollTop <= 24 && hasMoreHistory && !loadingOlder) {
              void loadOlderHistory();
            }
          }}
          className="flex-1 overflow-y-auto px-5 py-4"
        >
          <div ref={msgContentRef} className="space-y-4">

          {messages.length > 0 && (
            <div className="flex justify-center">
              {hasMoreHistory ? (
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={() => void loadOlderHistory()}
                  className="cursor-pointer rounded-full border border-[var(--e-border)] bg-[var(--e-surface)] px-3.5 py-1 text-[11.5px] font-medium text-[var(--e-accent)] transition hover:bg-[var(--e-active)] disabled:opacity-60"
                >
                  {loadingOlder ? t.channel.loadingOlder : t.channel.loadOlder}
                </button>
              ) : (
                <span className="text-[11px] text-[var(--e-muted)]">
                  {t.channel.allHistoryLoaded}
                </span>
              )}
            </div>
          )}

          {messages.map((m, idx) => {
            const prevMsg = idx > 0 ? messages[idx - 1] : null;
            const curDateKey = getDateKey(m.sentAtMs);
            const showDateDivider =
              Boolean(curDateKey) && (!prevMsg || getDateKey(prevMsg.sentAtMs) !== curDateKey);
            const dateDivider = showDateDivider ? (
              <div className="flex items-center gap-3 py-1">
                <span className="h-px flex-1 bg-[var(--e-border)]" />
                <span className="shrink-0 rounded-full bg-[var(--e-subtle)] px-3 py-0.5 text-[11px] font-medium text-[var(--e-muted)]">
                  {formatDateDivider(m.sentAtMs)}
                </span>
                <span className="h-px flex-1 bg-[var(--e-border)]" />
              </div>
            ) : null;

            const isHighlighted = Boolean(
              highlightedMsgId &&
                (highlightedMsgId === m.id ||
                  (m.serverMsgId && highlightedMsgId === m.serverMsgId)),
            );

            if (m.recalled) {
              return (
                <Fragment key={m.id}>
                  {dateDivider}
                  <div
                    data-msg-id={m.id}
                    data-server-msg-id={m.serverMsgId || ""}
                    className={`flex justify-center rounded-lg py-1 transition-colors duration-500 ${
                      isHighlighted ? "bg-[var(--e-active)] ring-1 ring-[var(--e-accent)]/40" : ""
                    }`}
                  >
                    <span className="text-[11px] px-3 py-0.5 rounded-md bg-[var(--e-subtle)] text-[var(--e-muted)]">
                      {m.author} 撤回了一条消息
                    </span>
                  </div>
                </Fragment>
              );
            }
            const isMine = m.author === senderMeta.author;
            const canPreviewAuthor = Boolean(m.authorId || members.some((item) => item.name === m.author));
            return (
              <Fragment key={m.id}>
                {dateDivider}
                <div
                  data-msg-id={m.id}
                  data-server-msg-id={m.serverMsgId || ""}
                  className={`group relative flex items-start gap-3 p-2 -mx-2 rounded-xl transition duration-300 ${
                    isHighlighted
                      ? "bg-[var(--e-active)] ring-1 ring-[var(--e-accent)]/45"
                      : "hover:bg-[var(--e-hover)]"
                  }`}
                >
                <button
                  type="button"
                  disabled={!canPreviewAuthor}
                  onClick={() => openAuthorPreview(m)}
                  title={canPreviewAuthor ? `查看 ${m.author} 的资料` : undefined}
                  className={`mt-0.5 shrink-0 rounded-full ${
                    canPreviewAuthor ? "cursor-pointer transition hover:opacity-85 active:scale-95" : ""
                  }`}
                >
                  <MistoAvatar
                    src={m.avatarUrl}
                    fallback={m.avatar}
                    bg={m.color}
                    alt={m.author}
                    className="w-9 h-9 rounded-full text-xs"
                  />
                </button>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-baseline gap-2">
                    <button
                      type="button"
                      disabled={!canPreviewAuthor}
                      onClick={() => openAuthorPreview(m)}
                      className={`font-semibold text-sm text-left ${
                        canPreviewAuthor
                          ? "cursor-pointer transition hover:text-[var(--e-accent)] hover:underline"
                          : ""
                      }`}
                    >
                      {m.author}
                    </button>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--e-subtle)] text-[var(--e-muted)]">
                      {resolveMessageRoleLabel(m.authorId, m.role)}
                    </span>
                    <span className="text-[11px] text-[var(--e-muted)]">{m.time}</span>
                    {m.status === "sending" && (
                      <span className="text-[10.5px] text-[var(--e-muted)]">
                        {m.isImage ? "上传中…" : "发送中…"}
                      </span>
                    )}
                    {m.status === "failed" && (
                      <button
                        type="button"
                        title={m.errorText ? `发送失败：${m.errorText}（点击重发）` : "发送失败，点击重发"}
                        onClick={() => {
                          const pendingImg = pendingImageFilesRef.current.get(m.id);
                          if (pendingImg) {
                            void handleSendImage(pendingImg.file, m.id);
                            return;
                          }
                          void handleSend(m.id, m.text, m.quote, m.replyToId);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--e-danger-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--e-danger)] transition hover:bg-[var(--e-danger)] hover:text-white"
                      >
                        <AlertCircle size={12} />
                        <span>重发</span>
                      </button>
                    )}
                  </div>
                  {m.quote && (
                    <button
                      type="button"
                      title="点击定位到被引用消息"
                      onClick={() =>
                        void jumpToChannelMessage({
                          replyToId: m.replyToId,
                          quote: m.quote,
                          fromIndex: idx,
                        })
                      }
                      className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg border-l-2 border-[var(--e-accent)] bg-[var(--e-subtle)] px-2.5 py-1 text-left text-xs text-[var(--e-muted)] transition hover:bg-[var(--e-active)] hover:text-[var(--e-ink)]"
                    >
                      <CornerUpLeft size={12} className="shrink-0 text-[var(--e-accent)]" />
                      <span className="truncate">{m.quote}</span>
                    </button>
                  )}
                  {(() => {
                    const attachment = resolveChatImageAttachment(m);
                    const legacyImgMatch =
                      !m.recalled && !attachment
                        ? m.text
                            .trim()
                            .match(
                              /^!\[([^\]]*)\]\((blob:[^)\s]+|https?:\/\/[^)\s]+|\/[^)\s]+)\)$/,
                            )
                        : null;
                    const resolvedImgUrl = m.recalled
                      ? ""
                      : attachment?.url || legacyImgMatch?.[2] || "";
                    if (resolvedImgUrl) {
                      const localFallback =
                        localChannelImageUrlsRef.current.get(m.id) ??
                        (m.serverMsgId
                          ? localChannelImageUrlsRef.current.get(m.serverMsgId)
                          : undefined);
                      const encryption = attachment?.encryption;
                      const attachmentRole = attachment?.role ?? "originalUrl";
                      const isEncrypted = Boolean(encryption);
                      // 加密频道图不能把密文 URL 直接交给 <img>，必须按消息身份走 SDK 下载并解密。
                      const reloadRemote = async (): Promise<string | null> => {
                        const channelId = activeChannel?.id;
                        if (!client || !channelId || !m.serverMsgId) return null;
                        try {
                          const conversationSeq = await resolveChatAttachmentSeq(
                            client,
                            channelId,
                            m.serverMsgId,
                            m.seq,
                          );
                          if (!conversationSeq) return null;
                          const bytes = await client.attachment.downloadChatAttachment({
                            conversationId: channelId,
                            serverMsgId: m.serverMsgId,
                            conversationSeq,
                            role: attachmentRole,
                            url: resolvedImgUrl,
                            kind: "image",
                            ...(encryption ? { encryption } : {}),
                          });
                          if (bytes && bytes.byteLength > 0) {
                            const copy = new Uint8Array(bytes.byteLength);
                            copy.set(bytes);
                            return URL.createObjectURL(
                              new Blob([copy], { type: encryption?.mimeType || "image/*" }),
                            );
                          }
                        } catch {
                          /* 解密失败由占位卡提示重拉，明文图回退防缓存重试 */
                        }
                        return null;
                      };
                      return (
                        <div className="inline-block overflow-hidden rounded-xl border border-[var(--e-border)] bg-[var(--e-surface-soft)] p-1">
                          <ChatImageBubble
                            src={resolvedImgUrl}
                            localFallbackUrl={localFallback}
                            preferSdkDownload={isEncrypted}
                            alt={legacyImgMatch?.[1] || "图片消息"}
                            sendStatus={m.status}
                            sendError={m.errorText}
                            maxClassName="max-h-72 max-w-[300px]"
                            onRetrySend={() => {
                              const pendingImg = pendingImageFilesRef.current.get(m.id);
                              if (pendingImg) {
                                void handleSendImage(pendingImg.file, m.id);
                              } else {
                                void handleSend(m.id, m.text, m.quote, m.replyToId);
                              }
                            }}
                            onReloadRemote={reloadRemote}
                            reloadKey={m.seq ?? 0}
                            onImageLoad={() => {
                              const el = msgListRef.current;
                              if (!el || skipAutoScrollRef.current) return;
                              if (
                                Date.now() < channelStickToBottomUntilRef.current ||
                                el.scrollHeight - el.scrollTop - el.clientHeight < 480
                              ) {
                                el.scrollTop = el.scrollHeight;
                              }
                            }}
                          />
                        </div>
                      );
                    }
                    return (
                      <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[var(--e-ink)]">
                        {m.text}
                      </p>
                    );
                  })()}
                  {m.translation && !m.hideTrans && (
                    <div className="mt-1 text-xs px-3 py-1.5 rounded-lg inline-block bg-[var(--e-subtle)] text-[var(--e-muted)]">
                      <span className="font-medium text-[var(--e-accent)] mr-1">译</span>
                      {m.translation}
                    </div>
                  )}
                </div>

                {/* 消息悬停操作条 */}
                <div className="opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition absolute right-2 -top-2 flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-[var(--e-surface)] border border-[var(--e-border-strong)] shadow-sm text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setReplyTarget({
                        id: m.id,
                        serverMsgId: m.serverMsgId,
                        seq: m.seq,
                        author: m.author,
                        preview: m.isImage
                          ? formatMessagePreview("[图片]", locale)
                          : m.text.replace(/\s+/g, " ").trim().slice(0, 48),
                        messageType: m.isImage ? 1 : 0,
                      })
                    }
                    className="px-2 py-0.5 rounded-md hover:bg-[var(--e-hover)] cursor-pointer"
                  >
                    回复
                  </button>
                  {!m.isImage && (
                    <button
                      type="button"
                      onClick={() => void handleTranslate(m.id)}
                      className="px-2 py-0.5 rounded-md hover:bg-[var(--e-hover)] cursor-pointer"
                    >
                      {m.translation && !m.hideTrans ? "收起译文" : "翻译"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => notify("已复制消息内容")}
                    className="px-2 py-0.5 rounded-md hover:bg-[var(--e-hover)] cursor-pointer"
                  >
                    复制
                  </button>
                  {isMine ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMessages((prev) =>
                          prev.map((x) => (x.id === m.id ? { ...x, recalled: true } : x)),
                        );
                        notify("已撤回消息");
                      }}
                      className="px-2 py-0.5 rounded-md hover:bg-[var(--e-hover)] text-[var(--e-muted)] cursor-pointer"
                    >
                      撤回
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const authorId = m.authorId?.trim();
                        const canReportUser = Boolean(authorId && authorId !== currentUserId);
                        onOpenReport(
                          canReportUser
                            ? {
                                label: `频道消息 · ${m.author}`,
                                kind: "user",
                                targetId: authorId,
                                messageIds: m.serverMsgId ? [m.serverMsgId] : undefined,
                                blockUserId: authorId,
                                blockUserName: m.author,
                              }
                            : {
                                label: `频道消息 · ${m.author}`,
                                kind: activeCosmosKey ? "community" : "app",
                                targetId: activeCosmosKey || undefined,
                                messageIds: m.serverMsgId ? [m.serverMsgId] : undefined,
                              },
                        );
                      }}
                      className="px-2 py-0.5 rounded-md hover:bg-[var(--e-hover)] text-[var(--e-amber)] cursor-pointer"
                    >
                      举报
                    </button>
                  )}
                  {canModPosts && featureFlags.enableAi && !m.isImage && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenAi({
                          mode: "chatToPost",
                          prompt: `请把「${m.author}」在【#${activeChannel?.name || "当前频道"}】分享的这条消息整理成一篇结构清晰的干货帖草稿`,
                          cmtyId: activeCosmosKey || undefined,
                          channelId: activeChannel?.id || undefined,
                          channelName: activeChannel?.name || undefined,
                          recentTurns: buildAiTurnsFromMessages([m]),
                          turnsVerified: true,
                        })
                      }
                      className="px-2 py-0.5 rounded-md hover:bg-[var(--e-hover)] text-[var(--e-accent)] cursor-pointer"
                    >
                      转干货
                    </button>
                  )}
                  {canModChannels && !isMine && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (client && m.serverMsgId && activeChannel?.id) {
                          try {
                            await client.message.recallMessage(
                              m.serverMsgId,
                              activeChannel.id,
                              activeChannel.id,
                            );
                          } catch (err) {
                            notify(
                              err instanceof Error ? `撤回失败：${err.message}` : "撤回该消息失败",
                            );
                            return;
                          }
                        }
                        setMessages((prev) =>
                          prev.map((x) =>
                            x.id === m.id ? { ...x, recalled: true, text: "管理员已撤回此消息" } : x,
                          ),
                        );
                        notify("已撤回该消息");
                      }}
                      className="px-2 py-0.5 rounded-md hover:bg-[var(--e-hover)] text-[var(--e-danger)] cursor-pointer"
                    >
                      撤回
                    </button>
                  )}
                </div>
              </div>
              </Fragment>
            );
          })}
          <div ref={messagesEndRef} />
          </div>
        </div>

        {/* 引用回复条 */}
        {replyTarget && (
          <div className="px-4 py-2 border-t border-[var(--e-border)] bg-[var(--e-subtle)] flex items-center justify-between text-xs">
            <button
              type="button"
              title="点击定位到被引用消息"
              onClick={() =>
                void jumpToChannelMessage({
                  replyToId: replyTarget.serverMsgId || replyTarget.id,
                  quote: formatReplyQuoteLabel(replyTarget.author, replyTarget.preview),
                })
              }
              className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-[var(--e-ink2)] transition hover:text-[var(--e-accent)]"
            >
              <CornerUpLeft size={13} className="shrink-0 text-[var(--e-accent)]" />
              <span className="truncate">
                回复 {formatReplyQuoteLabel(replyTarget.author, replyTarget.preview)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setReplyTarget(null)}
              className="text-[var(--e-muted)] hover:text-[var(--e-ink)] cursor-pointer ml-2"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* 输入区（角色不可发言或个人被禁言时，输入框与发送键均保留并显式给出禁用态与原因提示） */}
        <div className="p-3 border-t border-[var(--e-border)] shrink-0">
          {!activeChannel ? (
            <div className="rounded-lg py-2 text-center text-xs bg-[var(--e-subtle)] text-[var(--e-muted)]">
              当前社群暂无可用频道，管理员可在顶栏「管理」中新建频道
            </div>
          ) : isGuest ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--e-accent)]/25 bg-[var(--e-active)]/60 px-3.5 py-2.5">
              <span className="text-[12.5px] font-medium text-[var(--e-ink)]">
                正在以访客身份预览公开频道 · 加入社群后即可发言互动
              </span>
              <Button
                variant="primary"
                size="sm"
                disabled={joiningCosmos}
                onClick={() => void handleJoinCurrentCosmos()}
              >
                <UserPlus size={13} />
                <span>
                  {joiningCosmos
                    ? "加入中…"
                    : currentCosmos?.accessRule === "apply"
                      ? "申请加入社群"
                      : "立即加入社群"}
                </span>
              </Button>
            </div>
          ) : (
            <div
              className={`rounded-xl p-1.5 pl-2.5 border flex items-center gap-2 transition ${
                canSpeak
                  ? "bg-[var(--e-bg)] border-[var(--e-border)]"
                  : "bg-[rgba(217,119,6,0.06)] border-[rgba(217,119,6,0.28)]"
              }`}
            >
              {featureFlags.enableAi && (
                <Button
                  size="sm"
                  variant="ai"
                  disabled={!canSpeak}
                  onClick={() => setDraft((d) => `@奇点 ${d}`)}
                >
                  <Sparkles size={12} />
                  <span>@奇点</span>
                </Button>
              )}
              {!canSpeak && (
                <VolumeX size={15} className="shrink-0 text-[#b45309]" />
              )}
              <input
                type="text"
                value={canSpeak ? draft : ""}
                disabled={!canSpeak}
                title={speakBlockReason ?? undefined}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={(e) => {
                  if (!canSpeak) return;
                  // 社群频道与私聊共用同一套解析：截图粘贴即上传，文本粘贴仍交给输入框
                  const files = getClipboardImageFiles(e.clipboardData);
                  if (files.length === 0) return;
                  e.preventDefault();
                  for (const file of files) {
                    void handleSendImage(normalizeClipboardImageFile(file));
                  }
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter" && !e.shiftKey && canSpeak) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={
                  speakBlockReason ?? t.channel.sendPlaceholder(activeChannel.name)
                }
                className={`min-w-0 flex-1 bg-transparent outline-none text-sm py-1 ${
                  canSpeak
                    ? "text-[var(--e-ink)]"
                    : "cursor-not-allowed text-[#b45309] placeholder:text-[#b45309]/85 placeholder:font-medium"
                }`}
              />
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  void handleSendImage(file);
                }}
              />
              <button
                type="button"
                aria-label={speakBlockReason ?? "上传并发送图片"}
                title={speakBlockReason ?? "上传并发送图片（也可直接粘贴截图）"}
                disabled={!canSpeak || uploadingImg}
                onClick={() => imageInputRef.current?.click()}
                className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--e-muted)] hover:bg-[var(--e-hover)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ImageIcon size={15} />
              </button>
              <Button
                variant={canSpeak ? "primary" : "soft"}
                disabled={!canSpeak || !draft.trim()}
                title={speakBlockReason ?? t.channel.send}
                onClick={() => void handleSend()}
                className={!canSpeak ? "cursor-not-allowed text-[#b45309] opacity-85" : undefined}
              >
                {canSpeak ? (
                  t.channel.send
                ) : (
                  <>
                    <VolumeX size={13} />
                    <span>{selfMuted ? "已禁言" : "不可发言"}</span>
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* 可折叠右侧栏：在线成员 / 本频道帖子列表（小屏自动变为右侧滑出抽屉，层级高于顶栏与底栏） */}
      {rightRail === "members" && (
        <>
          <div
            className="fixed inset-0 z-[55] bg-[rgba(15,18,30,0.28)] backdrop-blur-[3px] xl:hidden"
            onClick={() => setRightRail(null)}
          />
          <aside className="fixed inset-y-0 right-0 z-[60] flex w-[min(84vw,296px)] shrink-0 flex-col gap-3 overflow-y-auto border-l border-[var(--e-border-strong)] bg-[var(--e-surface)] p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] text-xs shadow-2xl xl:static xl:z-auto xl:w-[224px] xl:rounded-[20px] xl:border xl:border-[var(--e-border)] xl:bg-[var(--e-rail-glass)] xl:p-4 xl:shadow-[var(--e-rail-shadow)] xl:backdrop-blur-xl 2xl:w-[248px]">
            <div className="flex items-center justify-between gap-2 font-semibold text-[var(--e-ink)]">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--e-online)]" />
                <span className="truncate">{t.channel.onlineMembers(totalCosmosOnline)}</span>
                {currentCosmos?.members ? (
                  <span className="text-[11px] font-normal text-[var(--e-muted)]">
                    / {currentCosmos.members}
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setRightRail(null)}
                className="cursor-pointer text-[var(--e-muted)] hover:text-[var(--e-ink)]"
              >
                <X size={14} />
              </button>
            </div>

            <div className="relative">
              <Search
                size={12}
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--e-muted)]"
              />
              <input
                type="search"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder={t.channel.searchMembers}
                aria-label={t.channel.searchMembers}
                className="h-8 w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] pr-7 pl-7 text-[11.5px] text-[var(--e-ink)] outline-none placeholder:text-[var(--e-muted)] focus:border-[var(--e-accent)]"
              />
              {memberSearch && (
                <button
                  type="button"
                  onClick={() => setMemberSearch("")}
                  aria-label="清空成员搜索"
                  className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-[var(--e-muted)] hover:text-[var(--e-ink)]"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {railMembersLoading && displayedRailMembers.length === 0 ? (
              <div className="py-6 text-center text-[11.5px] text-[var(--e-muted)]">
                正在同步成员状态…
              </div>
            ) : displayedRailMembers.length === 0 ? (
              <div className="py-6 text-center text-[11.5px] text-[var(--e-muted)]">
                {t.channel.noMatchingMembers}
              </div>
            ) : (
              <div className="space-y-3">
                {railPresenceGroups.online.length > 0 && (
                  <div className="space-y-1">
                    <div className="px-1.5 text-[10.5px] font-semibold tracking-wide text-[var(--e-success)]">
                      {t.channel.onlineMembers(
                        debouncedMemberSearch ? railPresenceGroups.online.length : totalCosmosOnline,
                      )}
                    </div>
                    {railPresenceGroups.online.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => void openMemberPreview(m)}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-lg p-1.5 text-left transition hover:bg-[var(--e-hover)]"
                      >
                        <div className="relative shrink-0">
                          <MistoAvatar
                            src={m.avatarUrl}
                            fallback={m.avatar}
                            bg={m.color}
                            alt={m.name}
                            className="h-7 w-7 rounded-full text-[11px]"
                          />
                          <span className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full bg-[var(--e-online)] ring-2 ring-[var(--e-surface)]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[var(--e-ink)]">{m.name}</div>
                          <div className="truncate text-[10px] text-[var(--e-muted)]">
                            {resolveRoleLabel(m.roleCode, m.roleName)}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {railPresenceGroups.offline.length > 0 && (
                  <div className="space-y-1">
                    <div className="px-1.5 text-[10.5px] font-semibold tracking-wide text-[var(--e-muted)]">
                      {t.channel.offlineMembers(railPresenceGroups.offline.length)}
                    </div>
                    {railPresenceGroups.offline.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => void openMemberPreview(m)}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-lg p-1.5 text-left opacity-70 transition hover:bg-[var(--e-hover)] hover:opacity-100"
                      >
                        <div className="relative shrink-0">
                          <MistoAvatar
                            src={m.avatarUrl}
                            fallback={m.avatar}
                            bg={m.color}
                            alt={m.name}
                            className="h-7 w-7 rounded-full text-[11px]"
                          />
                          <span className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full bg-[var(--e-border-strong)] ring-2 ring-[var(--e-surface)]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[var(--e-ink2)]">{m.name}</div>
                          <div className="truncate text-[10px] text-[var(--e-muted)]">
                            {resolveRoleLabel(m.roleCode, m.roleName)}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
        </>
      )}

      {rightRail === "posts" && activeChannel && (
        <>
          <div
            className="fixed inset-0 z-[55] bg-[rgba(15,18,30,0.28)] backdrop-blur-[3px] md:hidden"
            onClick={() => setRightRail(null)}
          />
          <aside className="fixed inset-y-0 right-0 z-[60] flex w-[min(88vw,320px)] shrink-0 flex-col gap-3 overflow-y-auto border-l border-[var(--e-border-strong)] bg-[var(--e-surface)] p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] text-xs shadow-2xl md:static md:z-auto md:w-[264px] md:rounded-[20px] md:border md:border-[var(--e-border)] md:bg-[var(--e-rail-glass)] md:p-4 md:shadow-[var(--e-rail-shadow)] md:backdrop-blur-xl 2xl:w-[296px]">
          {(() => {
            const chPosts = forumPosts
              .filter((p) => p.channelId === activeChannel.id)
              .slice()
              .sort((a, b) => Number(b.pinned) - Number(a.pinned));
            return (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--e-ink)]">
                    {t.channel.channelPosts(chPosts.length)}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveForumChannelId(activeChannel.id);
                        setActiveForumPostId(null);
                        setForumReturnTab("channel");
                        setSpaceTab("forum");
                      }}
                      className="cursor-pointer text-[11px] font-medium text-[var(--e-accent)] hover:underline"
                    >
                      {t.channel.goToForum}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightRail(null)}
                      className="cursor-pointer text-[var(--e-muted)] hover:text-[var(--e-ink)]"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                {chPosts.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-[var(--e-border)] bg-[var(--e-surface-soft)]/60 px-3 py-8 text-center">
                    <p className="text-[12px] text-[var(--e-muted)]">本频道还没有发布帖子</p>
                    <Button
                      variant="soft"
                      size="sm"
                      className="mt-2.5"
                      onClick={() => {
                        setActiveForumChannelId(activeChannel.id);
                        setActiveForumPostId(null);
                        setForumReturnTab("channel");
                        setSpaceTab("forum");
                      }}
                    >
                      前往发布第一篇
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {chPosts.map((post) => (
                      <button
                        key={post.id}
                        type="button"
                        onClick={() => {
                          setActiveForumChannelId(activeChannel.id);
                          setActiveForumPostId(post.id);
                          setForumReturnTab("channel");
                          setSpaceTab("forum");
                        }}
                        className="w-full cursor-pointer rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface)] p-3 text-left transition hover:border-[var(--e-accent)]/40 hover:shadow-sm"
                      >
                        <div className="mb-1 flex flex-wrap items-center gap-1 text-[10px] font-semibold">
                          {post.pinned && (
                            <span className="rounded bg-[var(--e-accent-soft)] px-1.5 py-0.5 text-[var(--e-accent)]">
                              置顶
                            </span>
                          )}
                          {post.essence && (
                            <span className="rounded bg-[var(--e-ai-soft)] px-1.5 py-0.5 text-[var(--e-ai)]">
                              精华
                            </span>
                          )}
                          {post.previewApproved ? (
                            <span className="rounded bg-[var(--e-success-soft)] px-1.5 py-0.5 text-[var(--e-success)]">
                              {t.forum.approvedBadge}
                            </span>
                          ) : (
                            <span
                              title={t.forum.pendingBadge}
                              className="rounded bg-[var(--e-surface-soft)] px-1.5 py-0.5 text-[var(--e-text-3)]"
                            >
                              {t.forum.pendingBadge}
                            </span>
                          )}
                        </div>
                        <div className="line-clamp-2 text-[12.5px] font-semibold leading-snug text-[var(--e-ink)]">
                          {post.title}
                        </div>
                        {post.aiSummary && (
                          <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--e-muted)]">
                            {post.aiSummary}
                          </p>
                        )}
                        <div className="mt-2 flex items-center justify-between text-[10.5px] text-[var(--e-muted)]">
                          <span className="truncate">{post.author} · {post.time}</span>
                          <span className="flex shrink-0 items-center gap-2 tabular-nums">
                            <span className="inline-flex items-center gap-0.5">
                              <Heart className="h-3 w-3" />
                              {post.likes}
                            </span>
                            <span className="inline-flex items-center gap-0.5">
                              <MessageSquare className="h-3 w-3" />
                              {post.commentCount ?? post.comments.length}
                            </span>
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            );
          })()}
        </aside>
        </>
      )}

      {/* 成员资料预览弹窗（按社群设置校验加好友与发起私聊权限） */}
      <Dialog
        open={Boolean(previewMember)}
        onClose={() => setPreviewMember(null)}
        title="成员资料"
        size="sm"
        footer={
          previewMember && previewMember.id !== currentUserId ? (
            <div className="flex w-full items-center justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  const targetMember = previewMember;
                  setPreviewMember(null);
                  onOpenReport({
                    label: `社群成员：${targetMember.name}`,
                    kind: "user",
                    targetId: targetMember.id,
                    blockUserId: targetMember.id,
                    blockUserName: targetMember.name,
                  });
                }}
              >
                举报
              </Button>
              <div className="flex items-center gap-2">
                {!memberPolicy.isFriend && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={
                      memberPolicy.loading ||
                      !memberPolicy.allowAddFriend ||
                      memberPolicy.addingFriend ||
                      memberPolicy.friendRequested
                    }
                    onClick={() => void handleAddMemberFriend()}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>
                      {memberPolicy.friendRequested
                        ? "已发送申请"
                        : !memberPolicy.allowAddFriend
                          ? "禁止加好友"
                          : memberPolicy.addingFriend
                            ? "发送中…"
                            : "加好友"}
                    </span>
                  </Button>
                )}
                <Button
                  variant={memberPolicy.isFriend ? "primary" : "glass"}
                  size="sm"
                  disabled={memberPolicy.loading || !memberPolicy.allowPrivateChat}
                  onClick={handleStartMemberDm}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>{memberPolicy.isFriend ? "发起私聊" : "尝试私聊"}</span>
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="primary" onClick={() => setPreviewMember(null)}>
              关闭
            </Button>
          )
        }
      >
        {previewMember && (
          <div className="space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="relative shrink-0">
                <MistoAvatar
                  src={previewMember.avatarUrl}
                  fallback={previewMember.avatar}
                  bg={previewMember.color}
                  alt={previewMember.name}
                  className="h-12 w-12 rounded-full text-[16px] shadow-sm"
                />
                <span
                  className={`absolute right-0 bottom-0 h-3.5 w-3.5 rounded-full ring-2 ring-[var(--e-surface)] ${
                    previewMember.online ? "bg-[var(--e-online)]" : "bg-[var(--e-border-strong)]"
                  }`}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[15px] font-semibold text-[var(--e-ink)]">
                    {previewMember.name}
                  </span>
                  {previewMember.id === currentUserId && (
                    <span className="rounded-full bg-[var(--e-subtle)] px-2 py-0.5 text-[10.5px] text-[var(--e-muted)]">
                      我自己
                    </span>
                  )}
                  {memberPolicy.isFriend && (
                    <span className="rounded-full bg-[var(--e-success-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--e-success)]">
                      已是好友
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex rounded-[6px] bg-[var(--e-active)] px-2 py-0.5 text-[11px] font-medium text-[var(--e-accent)]">
                    {resolveRoleLabel(previewMember.roleCode, previewMember.roleName)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                      previewMember.online
                        ? "bg-[var(--e-success-soft)] text-[var(--e-success)]"
                        : "bg-[var(--e-subtle)] text-[var(--e-muted)]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        previewMember.online ? "bg-[var(--e-online)]" : "bg-[var(--e-border-strong)]"
                      }`}
                    />
                    {previewMember.online ? "社群在线" : "离线"}
                  </span>
                </div>
              </div>
            </div>

            {previewMember.id !== currentUserId && (
              <div className="flex items-start gap-2 rounded-[10px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3 py-2 text-[12px] text-[var(--e-ink2)]">
                <Lock className="mt-[1px] h-3.5 w-3.5 shrink-0 text-[var(--e-muted)]" aria-hidden />
                <div className="min-w-0 flex-1">
                  {memberPolicy.loading ? (
                    <span>正在检查当前社群的好友与私聊权限…</span>
                  ) : !memberPolicy.allowAddFriend && !memberPolicy.isFriend ? (
                    <span>当前社群已关闭「成员互加好友」，暂时无法发送好友申请。</span>
                  ) : !memberPolicy.allowPrivateChat ? (
                    <span>{memberPolicy.privateChatReason || "当前社群设置不允许直接发起私聊。"}</span>
                  ) : memberPolicy.isFriend ? (
                    <span>已是好友，可直接发起 1 对 1 私聊。</span>
                  ) : (
                    <span>对方还不是你的好友，建议先「加好友」；若对方允许非好友私信，也可尝试直接私聊。</span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Dialog>

      {/* 历史消息搜索弹窗 */}
      <Dialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="搜索历史消息"
        subtitle="按关键词或发送者检索当前频道"
        size="md"
      >
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="输入关键词…"
          className="w-full h-[38px] px-3 rounded-[9px] bg-[var(--e-bg)] border border-[var(--e-border-strong)] outline-none text-sm text-[var(--e-ink)]"
        />
        <div className="max-h-60 overflow-y-auto space-y-1.5 text-xs">
          {searchingRemote && (
            <div className="py-3 text-center text-[var(--e-muted)]">正在检索服务端历史消息…</div>
          )}
          {searchHits.map((hit) => (
            <button
              key={hit.id}
              type="button"
              onClick={() => {
                setSearchOpen(false);
                void jumpToChannelMessage({ replyToId: hit.id, quote: `${hit.author}：${hit.text}` });
              }}
              className="w-full text-left p-2.5 rounded-lg bg-[var(--e-subtle)] hover:bg-[var(--e-hover)] cursor-pointer space-y-0.5"
            >
              <div className="flex justify-between">
                <span className="font-semibold">{hit.author}</span>
                <span className="text-[var(--e-muted)]">{hit.time}</span>
              </div>
              <div className="truncate text-[var(--e-ink2)]">{hit.text}</div>
            </button>
          ))}
          {!searchingRemote && searchHits.length === 0 && (
            <div className="py-6 text-center text-[var(--e-muted)]">无匹配的历史消息</div>
          )}
        </div>
      </Dialog>
    </section>
  );
}
