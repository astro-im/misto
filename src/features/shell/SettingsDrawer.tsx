"use client";
/** 右侧全功能滑出抽屉：1v1 私聊（仅私聊支持加宽）、联系人（仅好友）、通知（按角色权限隔离）与设置。 */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  AlertCircle,
  Bookmark,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpLeft,
  Download,
  Flag,
  Image as ImageIcon,
  Languages,
  LogOut,
  Maximize2,
  Minimize2,
  MonitorSmartphone,
  Pencil,
  Phone,
  Pin,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Undo2,
  UserPlus,
  Video,
  Volume2,
  X,
} from "lucide-react";
import {
  activeSpaceTabAtom,
  drawerAtom,
  hubOpenAtom,
  localeAtom,
  notifPrefsAtom,
  themeAtom,
  type LocaleCode,
} from "@/shared/state/appAtoms";
import { useMistoT } from "@/shared/i18n/messages";
import { MISTO_SOUNDS, playMistoSound, type MistoSoundId } from "@/shared/lib/sound";
import { BACK_PRIORITY, useBackLayer } from "@/shared/lib/backNavigation";
import {
  findQuotedTargetMessage,
  formatReplyQuoteLabel,
  REPLY_CONV_TYPE_SINGLE,
  scrollChildIntoContainerCenter,
  type ReplyTargetDraft,
} from "@/shared/lib/messageReply";
import { useConversationDraft } from "@/shared/lib/useConversationDraft";
import { markSelfMessageId, markSelfMessageSent } from "@/shared/lib/selfSendGuard";
import { formatSystemNotification } from "@/shared/lib/formatSystemNotification";
import {
  getDesktopNotificationPermission,
  requestDesktopNotificationPermission,
  showDesktopNotification,
} from "@/shared/lib/desktopNotification";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import {
  pwaInstallPromptAtom,
  pwaIsStandaloneAtom,
} from "@/features/pwa/PwaBootstrap";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Switch } from "@/shared/ui/Switch";
import { ChatImageBubble } from "@/shared/ui/ChatImageBubble";
import { formatMessagePreview } from "@/shared/lib/formatMessagePreview";
import {
  getClipboardImageFiles,
  normalizeClipboardImageFile,
} from "@/shared/lib/clipboardImage";
import type { ReportTarget } from "@/features/safety/ReportDialog";
import { GlobalBookmarksDialog } from "@/features/forum/components/GlobalBookmarksDialog";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import {
  listDeviceSessions,
  type DeviceSessionsSnapshot,
} from "@/adapters/sdk/deviceSessions";
import { DeviceSessionsDialog } from "./DeviceSessionsDialog";
import {
  bridgeDeactivateAccount,
  bridgeTranslate,
  bridgeUpdateNickname,
  createRequestId,
} from "@/adapters/sdk/mistoBridge";
import {
  formatDateDivider,
  formatShortTime,
  getDateKey,
  resolveChatAttachmentSeq,
  resolveUserProfiles,
  syncCommunityMembersAndOnline,
} from "@/adapters/sdk/mistoSdkSync";
import {
  compareDmMessages,
  mergeDmHistoryRows,
  toDmHistoryRow,
  type DmHistoryRow,
} from "./dmHistory";
import { resolveDmImageAttachment } from "./dmImage";
import { dmMessageFromRow } from "./dmMessage";
import { classifyDmSendFailure } from "./dmSendError";
import { hasPermission } from "@/features/cosmos/permissions";
import { outgoingCallFromView } from "@/features/voice/model/callFlow";
import { useVoiceRoom } from "@/features/voice/model/VoiceRoomProvider";
import {
  activeCallAtom,
  activeChannelIdAtom,
  activeCosmosKeyAtom,
  activeDmPeerIdAtom,
  blockedUsersAtom,
  channelsAtom,
  coldStartModeAtom,
  cosmosListAtom,
  cosmosMembersAtom,
  dmPeersAtom,
  friendRequestsAtom,
  joinRequestsAtom,
  personaAtom,
  profileInfoAtom,
  rolesAtom,
  systemNotifUnreadAtom,
  systemNotificationsAtom,
  toastAtom,
  type DmMessage,
  type SystemNotifItem,
} from "@/features/cosmos/model/mistoStore";

interface SettingsDrawerProps {
  onOpenReport: (target: ReportTarget) => void;
}

export function SettingsDrawer({ onOpenReport }: SettingsDrawerProps) {
  const router = useRouter();
  const { client, user, availability, latencyMs, configured, logout } = useMistoSdk();
  const t = useMistoT();
  const [drawer, setDrawer] = useAtom(drawerAtom);
  const [theme, setTheme] = useAtom(themeAtom);
  const [locale, setLocale] = useAtom(localeAtom);
  const [notif, setNotif] = useAtom(notifPrefsAtom);

  const persona = useAtomValue(personaAtom);
  const roles = useAtomValue(rolesAtom);
  const activeCosmosKey = useAtomValue(activeCosmosKeyAtom);
  const [channels, setChannels] = useAtom(channelsAtom);
  const setActiveChannelId = useSetAtom(activeChannelIdAtom);
  const setSpaceTab = useSetAtom(activeSpaceTabAtom);
  const setHubOpen = useSetAtom(hubOpenAtom);
  const setColdStart = useSetAtom(coldStartModeAtom);
  const [peers, setPeers] = useAtom(dmPeersAtom);
  const [friendRequests, setFriendRequests] = useAtom(friendRequestsAtom);
  const [joinRequests, setJoinRequests] = useAtom(joinRequestsAtom);
  const setCosmosList = useSetAtom(cosmosListAtom);
  const setMembers = useSetAtom(cosmosMembersAtom);
  const [blockedUsers, setBlockedUsers] = useAtom(blockedUsersAtom);
  const [profile, setProfile] = useAtom(profileInfoAtom);
  const [activeCall, setActiveCall] = useAtom(activeCallAtom);
  const { joinedRoom } = useVoiceRoom();
  const callStartingRef = useRef(false);
  const setToast = useSetAtom(toastAtom);

  const [pwaPrompt, setPwaPrompt] = useAtom(pwaInstallPromptAtom);
  const pwaStandalone = useAtomValue(pwaIsStandaloneAtom);
  const [expanded, setExpanded] = useState(false);
  const [dmSearch, setDmSearch] = useState("");
  const [activePeerId, setActivePeerId] = useAtom(activeDmPeerIdAtom);
  // 私聊详情是抽屉内的一层：返回先回私聊列表，再返回才关闭整个抽屉
  useBackLayer(
    drawer === "messages" && Boolean(activePeerId),
    () => setActivePeerId(null),
    BACK_PRIORITY.detail,
  );
  const [dmUploadingImg, setDmUploadingImg] = useState(false);
  const dmImageInputRef = useRef<HTMLInputElement | null>(null);
  const pendingDmImageFilesRef = useRef<
    Map<string, { file: File; previewUrl: string; peerId: string; conversationId?: string }>
  >(new Map());
  const [dmHasMore, setDmHasMore] = useState<Record<string, boolean>>({});
  const [dmLoadingOlder, setDmLoadingOlder] = useState(false);
  const skipDmAutoScrollRef = useRef(false);
  const [antiFraudVisible, setAntiFraudVisible] = useState(true);
  const [activePeerIsFriend, setActivePeerIsFriend] = useState<boolean | null>(null);
  const [activePeerDmBlocked, setActivePeerDmBlocked] = useState(false);
  const [activePeerAddingFriend, setActivePeerAddingFriend] = useState(false);
  const [activePeerFriendRequested, setActivePeerFriendRequested] = useState(false);
  const [lastFailedDmText, setLastFailedDmText] = useState("");
  const [cmtyPrivacy, setCmtyPrivacy] = useState({
    loaded: false,
    allowPrivateChat: true,
    allowAddFriend: true,
    showOnlineStatus: true,
  });
  // 全局“谁可以给我发消息”才是非好友私信的最终闸门；社群开关只能进一步收紧
  const [whoCanMessage, setWhoCanMessage] = useState<"friends" | "everyone">("friends");
  const [whoCanMessageLoaded, setWhoCanMessageLoaded] = useState(false);
  const [desktopNotifPerm, setDesktopNotifPerm] = useState<NotificationPermission | "unsupported">(
    "default",
  );
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [deviceSnapshot, setDeviceSnapshot] = useState<DeviceSessionsSnapshot | null>(null);

  useEffect(() => {
    setDesktopNotifPerm(getDesktopNotificationPermission());
  }, [drawer]);

  // 进入设置时预取一次登录设备摘要，让入口直接显示“N 台在线”；服务端未启用设备模块时静默降级
  useEffect(() => {
    if (!client) {
      setDeviceSnapshot(null);
      return;
    }
    if (drawer !== "settings") return;
    let cancelled = false;
    void listDeviceSessions(client)
      .then((snapshot) => {
        if (!cancelled) setDeviceSnapshot(snapshot);
      })
      .catch(() => {
        if (!cancelled) setDeviceSnapshot(null);
      });
    return () => {
      cancelled = true;
    };
  }, [drawer, client]);

  const [notifItems, setNotifItems] = useAtom(systemNotificationsAtom);
  const [notifUnreadCount, setNotifUnreadCount] = useAtom(systemNotifUnreadAtom);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState("");

  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [friendInput, setFriendInput] = useState("");
  const [friendReqTab, setFriendReqTab] = useState<"received" | "sent">("received");
  const [sentFriendRequests, setSentFriendRequests] = useState<
    Array<{
      id: string;
      targetId: string;
      name: string;
      note: string;
      status: number;
      time: string;
    }>
  >([]);
  const [cancellingReqId, setCancellingReqId] = useState<string | null>(null);

  const [autoTranslate, setAutoTranslate] = useState(true);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [profileNameDraft, setProfileNameDraft] = useState(profile.name);
  const [profileBioDraft, setProfileBioDraft] = useState(profile.bio);
  const [blacklistOpen, setBlacklistOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [myComplaintsOpen, setMyComplaintsOpen] = useState(false);
  const [myComplaintsLoading, setMyComplaintsLoading] = useState(false);
  const [myComplaints, setMyComplaints] = useState<
    Array<{
      complaintId: string;
      targetId: string;
      targetType: number;
      type: number;
      description: string;
      status: number;
      createdAt: number;
      feedback: string;
      handleTime: number;
    }>
  >([]);
  const [remarkTarget, setRemarkTarget] = useState<{ id: string; name: string } | null>(null);
  const [remarkDraft, setRemarkDraft] = useState("");
  const [remarkSaving, setRemarkSaving] = useState(false);
  const [deleteFriendTarget, setDeleteFriendTarget] = useState<{ id: string; name: string } | null>(null);
  const [deletingFriend, setDeletingFriend] = useState(false);
  const dmScrollRef = useRef<HTMLDivElement | null>(null);
  const localDmImageUrlsRef = useRef<Map<string, string>>(new Map());
  const [dmReplyTargets, setDmReplyTargets] = useState<Record<string, ReplyTargetDraft | null>>({});
  const dmReplyTarget = activePeerId ? dmReplyTargets[activePeerId] ?? null : null;
  const setDmReplyTarget = (next: ReplyTargetDraft | null) => {
    if (!activePeerId) return;
    setDmReplyTargets((prev) => {
      if ((prev[activePeerId] ?? null) === next) return prev;
      const updated = { ...prev };
      if (next) updated[activePeerId] = next;
      else delete updated[activePeerId];
      return updated;
    });
  };
  const [highlightedDmMsgId, setHighlightedDmMsgId] = useState<string | null>(null);
  const dmHighlightTimerRef = useRef<number | null>(null);
  const dmJumpAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    dmJumpAbortRef.current?.abort();
    setHighlightedDmMsgId(null);
  }, [activePeerId, drawer]);

  useEffect(() => {
    return () => {
      dmJumpAbortRef.current?.abort();
      if (dmHighlightTimerRef.current !== null) {
        window.clearTimeout(dmHighlightTimerRef.current);
      }
    };
  }, []);

  const canApproveJoin = hasPermission(persona, "approve_join", roles);
  const isMessagesTab = drawer === "messages";
  const drawerWidth =
    isMessagesTab && expanded ? "w-[min(92vw,720px)]" : "w-[min(100vw,440px)]";

  // 点开某个私聊会话时做一次按需在线态校准（不轮询），覆盖非好友私聊与离线补拉新会话
  useEffect(() => {
    if (drawer !== "messages" || !activePeerId || !client) return;
    let cancelled = false;
    void client.online
      .checkOnlineStatus(activePeerId)
      .then((res) => {
        if (cancelled || !res) return;
        const nextOnline = Boolean(res.isOnline);
        setPeers((prev) =>
          prev.map((p) => (p.id === activePeerId && p.online !== nextOnline ? { ...p, online: nextOnline } : p)),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [drawer, activePeerId, client, setPeers]);

  useEffect(() => {
    if (!myComplaintsOpen || !client) return;
    let cancelled = false;
    setMyComplaintsLoading(true);
    void client.complaint
      .listMyComplaints({ page: 1, size: 20 })
      .then((res) => {
        if (!cancelled) {
          setMyComplaints(res.items ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setMyComplaints([]);
      })
      .finally(() => {
        if (!cancelled) setMyComplaintsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [myComplaintsOpen, client]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!drawer) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setDrawer(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawer, setDrawer]);

  const blockedNameSet = useMemo(
    () => new Set(blockedUsers.flatMap((b) => [b.userId, b.name])),
    [blockedUsers],
  );

  const filteredPeers = useMemo(() => {
    const q = dmSearch.trim().toLowerCase();
    return peers
      .filter((p) => !blockedNameSet.has(p.id) && !blockedNameSet.has(p.name))
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.preview.toLowerCase().includes(q))
      .slice()
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [peers, dmSearch, blockedNameSet]);

  const activePeer = activePeerId ? peers.find((p) => p.id === activePeerId) ?? null : null;
  // 未发送的私聊草稿按会话隔离：切换对端时不会把文字带过去，切回原会话仍可继续编辑。
  const { draft: dmDraft, setDraft: setDmDraft } = useConversationDraft(activePeer?.id ?? "");
  const activePeerConvId = activePeer?.conversationId ?? "";
  const activeMsgCount = activePeer?.msgs.length ?? 0;
  const activeLastMsgId =
    activePeer && activePeer.msgs.length > 0
      ? activePeer.msgs[activePeer.msgs.length - 1]?.id ?? ""
      : "";
  const loadedDmKeyRef = useRef<string | null>(null);
  const prevDmScrollKeyRef = useRef<string>("");
  const dmStickToBottomUntilRef = useRef<number>(0);

  // 无论从首页故事条、频道成员还是抽屉会话列表点开 1v1 私聊，统一拉取真实会话历史并清零未读
  useEffect(() => {
    if (drawer !== "messages" || !activePeerId) {
      loadedDmKeyRef.current = null;
      return;
    }
    const loadKey = `${activePeerId}:${activePeerConvId}`;
    if (loadedDmKeyRef.current === loadKey) return;
    loadedDmKeyRef.current = loadKey;

    setPeers((prev) => prev.map((p) => (p.id === activePeerId ? { ...p, unread: 0 } : p)));
    if (!client || !user || !activePeerConvId) return;

    let cancelled = false;
    void (async () => {
      try {
        // 本地快照先上屏；服务端最新页并行拉取，返回后再合并，避免打开会话干等网络
        const pagePromise = client.openConversation(activePeerConvId, { limit: 30 });
        const remotePromise = client.message
          .getMessageHistory(activePeerConvId, 0, 30)
          .catch(() => null);

        const page = await pagePromise;
        if (cancelled) return;

        const applyRows = (rows: DmHistoryRow[], hasMore: boolean) => {
          const mappedMsgs: DmMessage[] = rows.map((row) =>
            dmMessageFromRow(row, user.userId, locale),
          );
          const maxSeq = Math.max(
            page.convMaxSeq ?? 0,
            ...rows.map((row) => row.conversationSeq ?? 0),
          );
          setDmHasMore((prev) => ({ ...prev, [activePeerId]: hasMore }));
          setPeers((prev) =>
            prev.map((p) => {
              if (p.id !== activePeerId) return p;
              const byKey = new Map<string, DmMessage>();
              for (const m of mappedMsgs) byKey.set(m.serverMsgId || m.id, m);
              // 拉取期间可能已有实时新消息，按 serverMsgId/id 合并去重，避免被历史页覆盖
              for (const m of p.msgs) {
                const key = m.serverMsgId || m.id;
                if (!byKey.has(key)) byKey.set(key, m);
              }
              return {
                ...p,
                msgs: [...byKey.values()].sort(compareDmMessages),
                unread: 0,
              };
            }),
          );
          if (maxSeq > 0) {
            void client.markRead(activePeerConvId, maxSeq).catch(() => {});
          }
        };

        let rows = mergeDmHistoryRows((page.messages ?? []).map(toDmHistoryRow));
        let hasMore = Boolean(page.hasMore);
        // 服务端历史接口不可用且本地又为空时，退化为向上翻页再拉一页
        if (rows.length === 0 && page.convMaxSeq > 0) {
          const fetched = await client
            .loadOlder(activePeerConvId, page.convMaxSeq + 1, 30)
            .catch(() => null);
          if (cancelled) return;
          if (fetched) {
            rows = mergeDmHistoryRows(rows, (fetched.messages ?? []).map(toDmHistoryRow));
            hasMore = Boolean(fetched.hasMore);
          }
        }
        applyRows(rows, hasMore);

        const remote = await remotePromise;
        if (cancelled || !remote) return;
        applyRows(
          mergeDmHistoryRows(rows, (remote.messages ?? []).map(toDmHistoryRow)),
          Boolean(hasMore || remote.hasMore),
        );
      } catch {
        /* 本地快照或网络不可用时保留当前消息列表 */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [drawer, activePeerId, activePeerConvId, client, user, setPeers]);

  useEffect(() => {
    if (drawer !== "messages" || !activePeerId) {
      prevDmScrollKeyRef.current = "";
      dmStickToBottomUntilRef.current = 0;
      return;
    }
    const el = dmScrollRef.current;
    if (!el) return;
    if (skipDmAutoScrollRef.current) {
      skipDmAutoScrollRef.current = false;
      return;
    }
    const scrollKey = `${drawer}:${activePeerId}`;
    const isEnteringChat = prevDmScrollKeyRef.current !== scrollKey;
    if (isEnteringChat) {
      prevDmScrollKeyRef.current = scrollKey;
      // 刚切入单聊的 1.2s 内，远端增量合并与异步图片解密完成后都无条件吸底（用户手动上滑即刻取消）
      dmStickToBottomUntilRef.current = Date.now() + 1200;
    }
    const shouldSnapInstant = isEnteringChat || Date.now() < dmStickToBottomUntilRef.current;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      if (shouldSnapInstant) {
        el.scrollTop = el.scrollHeight;
        raf2 = window.requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      } else {
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      }
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [drawer, activePeerId, activeMsgCount, activeLastMsgId]);

  useEffect(() => {
    if (drawer !== "notifications" || !client) return;
    let cancelled = false;
    setNotifLoading(true);
    setNotifError("");
    void client.notification
      .pull({ page: 1, size: 30 })
      .then((res) => {
        if (cancelled) return;
        setNotifItems((res.notifications ?? []) as SystemNotifItem[]);
        setNotifUnreadCount(res.unreadCount ?? 0);
      })
      .catch(async (err) => {
        if (cancelled) return;
        try {
          const cached = await client.notification.list();
          if (cancelled) return;
          if (cached.length > 0) {
            setNotifItems(cached as SystemNotifItem[]);
            setNotifUnreadCount(cached.filter((n) => !n.read).length);
            return;
          }
        } catch {
          /* 忽略本地缓存读取失败 */
        }
        setNotifError(err instanceof Error ? err.message : "服务端暂未返回站内通知");
      })
      .finally(() => {
        if (!cancelled) setNotifLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [drawer, client, setNotifItems, setNotifUnreadCount]);

  // 打开「联系人」或「通知」抽屉时，实时拉取收到的待处理好友申请与我发出的好友申请
  useEffect(() => {
    if ((drawer !== "contacts" && drawer !== "notifications") || !client) return;
    let cancelled = false;
    void Promise.allSettled([
      client.contact.listRequests(0 as never, 1, 30, 0 as never),
      client.contact.listRequests(undefined, 1, 30, 1 as never),
    ]).then(([recvRes, sentRes]) => {
      if (cancelled) return;
      if (recvRes.status === "fulfilled") {
        setFriendRequests(
          (recvRes.value.requests ?? []).map((r) => ({
            id: String(r.requestId),
            requesterId: r.requesterId,
            name: r.requesterName || r.requesterId || "新朋友",
            note: r.message || "请求添加你为好友",
          })),
        );
      }
      if (sentRes.status === "fulfilled") {
        setSentFriendRequests(
          (sentRes.value.requests ?? []).map((r) => ({
            id: String(r.requestId),
            targetId: r.targetId || "",
            name: r.targetName || r.targetId || "用户",
            note: r.message || "",
            status: typeof r.status === "number" ? r.status : 0,
            time: r.requestTime ? formatShortTime(r.requestTime) : "",
          })),
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [drawer, client, setFriendRequests]);

  // 进入 1v1 私聊时检查对方是否为好友，便于非好友场景给出明确引导与一键加好友入口
  useEffect(() => {
    if (drawer !== "messages" || !activePeerId || !client) {
      setActivePeerIsFriend(null);
      setActivePeerDmBlocked(false);
      setActivePeerFriendRequested(false);
      setLastFailedDmText("");
      return;
    }
    let cancelled = false;
    setActivePeerDmBlocked(false);
    setActivePeerFriendRequested(false);
    setLastFailedDmText("");
    void client.contact
      .checkFriend(activePeerId)
      .then((res) => {
        if (!cancelled) setActivePeerIsFriend(Boolean(res));
      })
      .catch(() => {
        if (!cancelled) setActivePeerIsFriend(null);
      });
    return () => {
      cancelled = true;
    };
  }, [drawer, activePeerId, client]);

  // 打开设置抽屉时拉取当前社群的个人隐私配置（是否允许同社群非好友私信 / 加好友）
  useEffect(() => {
    if (drawer !== "settings" || !client || !activeCosmosKey) return;
    let cancelled = false;
    void client.cmty
      .privacySettings(activeCosmosKey)
      .then((res) => {
        if (cancelled) return;
        setCmtyPrivacy({
          loaded: true,
          allowPrivateChat: res.allowPrivateChat ?? true,
          allowAddFriend: res.allowAddFriend ?? true,
          showOnlineStatus: res.showOnlineStatus ?? true,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setCmtyPrivacy((prev) => ({ ...prev, loaded: true }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [drawer, client, activeCosmosKey]);

  // 全局消息隐私：非好友私信的最终闸门，缺了它社群里的“允许私聊”也无法真正发出去
  useEffect(() => {
    if (drawer !== "settings") return;
    if (!client) {
      setWhoCanMessageLoaded(true);
      return;
    }
    let cancelled = false;
    void client.setting
      .get()
      .then((res) => {
        if (cancelled) return;
        setWhoCanMessage(res.whoCanMessage === "everyone" ? "everyone" : "friends");
        setWhoCanMessageLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setWhoCanMessageLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [drawer, client]);

  if (!drawer) return null;

  function openPeerChat(peerId: string) {
    loadedDmKeyRef.current = null;
    setActivePeerId(peerId);
    setPeers((prev) => prev.map((p) => (p.id === peerId ? { ...p, unread: 0 } : p)));
  }

  async function loadOlderDm() {
    if (!client || !user || !activePeer?.conversationId || dmLoadingOlder) return;
    const seqs = activePeer.msgs
      .map((m) => m.seq)
      .filter((s): s is number => typeof s === "number" && s > 0);
    const oldestSeq = seqs.length > 0 ? Math.min(...seqs) : 0;
    if (oldestSeq <= 1) {
      setDmHasMore((prev) => ({ ...prev, [activePeer.id]: false }));
      return;
    }
    const container = dmScrollRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;
    setDmLoadingOlder(true);
    try {
      const older = await client.loadOlder(activePeer.conversationId, oldestSeq, 30);
      const mapped = (older.messages ?? []).map((m) =>
        dmMessageFromRow(toDmHistoryRow(m), user.userId, locale),
      );
      setDmHasMore((prev) => ({
        ...prev,
        [activePeer.id]: Boolean(older.hasMore && mapped.length > 0),
      }));
      if (mapped.length > 0) {
        skipDmAutoScrollRef.current = true;
        setPeers((prev) =>
          prev.map((p) => {
            if (p.id !== activePeer.id) return p;
            const existingIds = new Set(p.msgs.map((x) => x.id));
            const uniqueOlder = mapped.filter((x) => !existingIds.has(x.id));
            return { ...p, msgs: [...uniqueOlder, ...p.msgs] };
          }),
        );
        window.requestAnimationFrame(() => {
          if (container) {
            container.scrollTop = container.scrollHeight - prevScrollHeight;
          }
        });
      }
    } catch (err) {
      setToast(err instanceof Error ? `加载历史消息失败：${err.message}` : "加载历史消息失败");
    } finally {
      setDmLoadingOlder(false);
    }
  }

  const flashAndScrollToDmMsg = (targetId: string) => {
    dmStickToBottomUntilRef.current = 0;
    skipDmAutoScrollRef.current = true;
    const locateNode = () => {
      const container = dmScrollRef.current;
      if (!container) return null;
      return (
        Array.from(container.querySelectorAll<HTMLElement>("[data-dm-msg-id]")).find(
          (el) => el.dataset.dmMsgId === targetId || el.dataset.dmServerMsgId === targetId,
        ) ?? null
      );
    };
    window.requestAnimationFrame(() => {
      const el = locateNode();
      if (el) {
        scrollChildIntoContainerCenter(dmScrollRef.current, el);
      } else {
        window.requestAnimationFrame(() => {
          scrollChildIntoContainerCenter(dmScrollRef.current, locateNode());
        });
      }
      setHighlightedDmMsgId(targetId);
      if (dmHighlightTimerRef.current !== null) {
        window.clearTimeout(dmHighlightTimerRef.current);
      }
      dmHighlightTimerRef.current = window.setTimeout(() => {
        setHighlightedDmMsgId((prev) => (prev === targetId ? null : prev));
        dmHighlightTimerRef.current = null;
      }, 2200);
    });
  };

  async function jumpToDmMessage(options: {
    replyToId?: string;
    quote?: string | null;
    fromIndex?: number;
  }) {
    if (!activePeer) return;
    const myDisplayName = user?.nickname || profile.name || "我";
    const decorateWithAuthor = (list: typeof activePeer.msgs) =>
      list.map((item) => ({
        ...item,
        author: item.from === "me" ? myDisplayName : activePeer.name,
      }));

    const directHit = findQuotedTargetMessage(decorateWithAuthor(activePeer.msgs), options);
    if (directHit) {
      flashAndScrollToDmMsg(directHit.id);
      return;
    }

    const targetId = options.replyToId?.trim();
    if (!client || !user || !activePeer.conversationId || (!targetId && !options.quote?.trim())) {
      setToast("未找到被引用的原消息");
      return;
    }

    dmJumpAbortRef.current?.abort();
    const controller = new AbortController();
    dmJumpAbortRef.current = controller;

    let workingList = activePeer.msgs;
    let canLoadMore = dmHasMore[activePeer.id] ?? true;

    for (let step = 0; step < 6 && canLoadMore && !controller.signal.aborted; step += 1) {
      const seqs = workingList
        .map((m) => m.seq)
        .filter((s): s is number => typeof s === "number" && s > 0);
      const oldestSeq = seqs.length > 0 ? Math.min(...seqs) : 0;
      if (oldestSeq <= 1) {
        canLoadMore = false;
        setDmHasMore((prev) => ({ ...prev, [activePeer.id]: false }));
        break;
      }

      try {
        const older = await client.loadOlder(activePeer.conversationId, oldestSeq, 30);
        if (controller.signal.aborted) return;
        const mapped = (older.messages ?? []).map((m) =>
          dmMessageFromRow(toDmHistoryRow(m), user.userId, locale),
        );
        canLoadMore = Boolean(older.hasMore && mapped.length > 0);
        setDmHasMore((prev) => ({ ...prev, [activePeer.id]: canLoadMore }));
        if (mapped.length === 0) break;

        const existingIds = new Set(workingList.map((x) => x.id));
        const uniqueOlder = mapped.filter((x) => !existingIds.has(x.id));
        if (uniqueOlder.length === 0) break;

        workingList = [...uniqueOlder, ...workingList];
        dmStickToBottomUntilRef.current = 0;
        skipDmAutoScrollRef.current = true;
        setPeers((prev) =>
          prev.map((p) => {
            if (p.id !== activePeer.id) return p;
            const prevIds = new Set(p.msgs.map((x) => x.id));
            const toPrepend = uniqueOlder.filter((x) => !prevIds.has(x.id));
            return toPrepend.length > 0 ? { ...p, msgs: [...toPrepend, ...p.msgs] } : p;
          }),
        );

        const loadedHit = findQuotedTargetMessage(decorateWithAuthor(workingList), {
          replyToId: targetId,
          quote: options.quote,
        });
        if (loadedHit) {
          flashAndScrollToDmMsg(loadedHit.id);
          return;
        }
      } catch {
        break;
      }
    }

    if (!controller.signal.aborted) {
      setToast("未找到被引用的原消息（可能已被删除或过于久远）");
    }
  }

  async function sendDm(
    retryMsgId?: string,
    retryText?: string,
    retryQuote?: string | null,
    retryReplyToId?: string,
  ) {
    if (!activePeer) return;
    const text = (retryText ?? dmDraft).trim();
    if (!text) return;
    const targetPeerId = activePeer.id;
    let convId = activePeer.conversationId;
    const draftReply = retryMsgId ? null : dmReplyTarget;
    const activeQuote = retryMsgId
      ? (retryQuote ?? null)
      : draftReply
        ? formatReplyQuoteLabel(draftReply.author, draftReply.preview)
        : null;
    const activeReplyToId = retryMsgId
      ? retryReplyToId
      : draftReply?.serverMsgId || draftReply?.id;
    const activeRefServerId = retryMsgId
      ? retryReplyToId && !retryReplyToId.startsWith("dm_local_") && !retryReplyToId.startsWith("dm_")
        ? retryReplyToId
        : undefined
      : draftReply?.serverMsgId;
    const activeRefMsgType = draftReply?.messageType ?? 0;
    const composedFallbackText = activeQuote ? `> ${activeQuote}\n${text}` : text;
    const localId = retryMsgId || `dm_local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (!retryMsgId) {
      setDmDraft("");
      setDmReplyTarget(null);
    }

    // 乐观插入发送中气泡（或重试时恢复为发送中）
    setPeers((prev) =>
      prev.map((p) => {
        if (p.id !== targetPeerId) return p;
        const exists = p.msgs.some((m) => m.id === localId);
        const nextMsgs = exists
          ? p.msgs.map((m) =>
              m.id === localId ? { ...m, status: "sending" as const, errorText: undefined } : m,
            )
          : [
              ...p.msgs,
              {
                id: localId,
                sentAtMs: Date.now(),
                from: "me" as const,
                text,
                ...(activeQuote ? { quote: activeQuote } : {}),
                ...(activeReplyToId ? { replyToId: activeReplyToId } : {}),
                time: "刚刚",
                status: client ? ("sending" as const) : undefined,
              },
            ];
        return { ...p, preview: text, time: "刚刚", msgs: nextMsgs };
      }),
    );

    if (!client) return;
    if (activePeerDmBlocked) {
      setToast("对方不允许非好友私信，请先发送好友申请");
      return;
    }
    markSelfMessageSent(convId || targetPeerId);

    try {
      // @astro/sdk@1.1.5 已将 11033100 (code 310) 标为不可重试，收到即刻 reject 并透传真实错误码
      const res =
        activeQuote && activeRefServerId
          ? await client.message.reply({
              to: targetPeerId,
              conversationId: convId,
              conversationType: REPLY_CONV_TYPE_SINGLE,
              referenced: {
                serverMsgId: activeRefServerId,
                messageType: activeRefMsgType,
                previewContent: activeQuote,
              },
              content: {
                to: targetPeerId,
                content: text,
                conversationId: convId,
                conversationType: REPLY_CONV_TYPE_SINGLE,
              },
            })
          : await client.message.sendTextMessage({
              to: targetPeerId,
              content: composedFallbackText,
              conversationId: convId,
              conversationType: 0 as never,
            });
      const serverMsgId = res.serverMsgId;
      convId = res.convId || convId;
      markSelfMessageSent(convId || targetPeerId);
      markSelfMessageId(serverMsgId);
      setPeers((prev) =>
        prev.map((p) =>
          p.id === targetPeerId
            ? {
                ...p,
                conversationId: convId,
                msgs: p.msgs.map((m) =>
                  m.id === localId
                    ? {
                        ...m,
                        id: serverMsgId || localId,
                        serverMsgId,
                        seq: res.conversationSeq ?? m.seq,
                        status: undefined,
                        errorText: undefined,
                      }
                    : m,
                ),
              }
            : p,
        ),
      );
    } catch (err) {
      const failure = classifyDmSendFailure(err, "消息发送超时或服务端异常");
      if (failure.needsFriend) {
        setActivePeerIsFriend(false);
        setActivePeerDmBlocked(true);
        setLastFailedDmText(text);
      }
      setPeers((prev) =>
        prev.map((p) =>
          p.id === targetPeerId
            ? {
                ...p,
                msgs: p.msgs.map((m) =>
                  m.id === localId
                    ? { ...m, status: "failed" as const, errorText: failure.message }
                    : m,
                ),
              }
            : p,
        ),
      );
      setToast(failure.toast);
    }
  }

  async function sendDmImage(file: File, retryLocalId?: string) {
    if (!activePeer) return;
    if (!client) {
      setToast("请先登录后再发送图片");
      return;
    }
    const targetPeerId = activePeer.id;
    let convId = activePeer.conversationId;
    const localId =
      retryLocalId || `dm_img_local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const existing = pendingDmImageFilesRef.current.get(localId);
    const previewUrl = existing?.previewUrl || URL.createObjectURL(file);
    localDmImageUrlsRef.current.set(localId, previewUrl);
    pendingDmImageFilesRef.current.set(localId, {
      file,
      previewUrl,
      peerId: targetPeerId,
      conversationId: convId,
    });
    const localPreviewText = formatMessagePreview("[图片]", locale);

    setPeers((prev) =>
      prev.map((p) => {
        if (p.id !== targetPeerId) return p;
        const exists = p.msgs.some((m) => m.id === localId);
        const nextMsgs = exists
          ? p.msgs.map((m) =>
              m.id === localId ? { ...m, status: "sending" as const, errorText: undefined } : m,
            )
          : [
              ...p.msgs,
              {
                id: localId,
                sentAtMs: Date.now(),
                from: "me" as const,
                text: localPreviewText,
                imageUrl: previewUrl,
                time: "刚刚",
                status: "sending" as const,
              },
            ];
        return { ...p, preview: localPreviewText, time: "刚刚", msgs: nextMsgs };
      }),
    );

    setDmUploadingImg(true);
    try {
      // 按 @astro/sdk@1.1.5 最新规范：聊天图片使用 AES-256-GCM 加密上传并发送标准 IMAGE 消息
      const up = await client.attachment.uploadFile(file, {
        scene: "message",
        fileName: file.name,
        mimeType: file.type,
        encrypt: true,
        messageTarget: {
          type: "single",
          peerUserId: targetPeerId,
          ...(convId ? { conversationId: convId } : {}),
        },
      });
      const url =
        up.url ||
        up.previewUrl ||
        (await client.attachment.getPreviewUrl(up.attachmentId));
      if (!url) {
        throw new Error("图片上传未返回有效地址");
      }
      markSelfMessageSent(convId || targetPeerId);
      const res = await client.message.sendImageMessage({
        to: targetPeerId,
        conversationId: convId,
        conversationType: 0 as never,
        originalUrl: url,
        name: file.name,
        size: file.size,
        ...(up.encryption ? { originalEncryption: up.encryption } : {}),
      });
      const serverMsgId = res.serverMsgId;
      convId = res.convId || convId;
      if (serverMsgId) {
        localDmImageUrlsRef.current.set(serverMsgId, previewUrl);
      }
      markSelfMessageSent(convId || targetPeerId);
      markSelfMessageId(serverMsgId);
      setPeers((prev) =>
        prev.map((p) =>
          p.id === targetPeerId
            ? {
                ...p,
                conversationId: convId,
                msgs: p.msgs.map((m) =>
                  m.id === localId
                    ? {
                        ...m,
                        id: serverMsgId || localId,
                        serverMsgId,
                        seq: res.conversationSeq ?? m.seq,
                        text: localPreviewText,
                        imageUrl: url,
                        originalEncryption: up.encryption,
                        status: undefined,
                        errorText: undefined,
                      }
                    : m,
                ),
              }
            : p,
        ),
      );
      pendingDmImageFilesRef.current.delete(localId);
    } catch (err) {
      const failure = classifyDmSendFailure(err, "图片上传或发送失败");
      if (failure.needsFriend) {
        setActivePeerIsFriend(false);
        setActivePeerDmBlocked(true);
      }
      setPeers((prev) =>
        prev.map((p) =>
          p.id === targetPeerId
            ? {
                ...p,
                msgs: p.msgs.map((m) =>
                  m.id === localId
                    ? { ...m, status: "failed" as const, errorText: failure.message }
                    : m,
                ),
              }
            : p,
        ),
      );
      window.requestAnimationFrame(() => {
        const el = dmScrollRef.current;
        if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 420) {
          el.scrollTop = el.scrollHeight;
        }
      });
      setToast(`图片发送失败：${failure.message}`);
    } finally {
      setDmUploadingImg(false);
    }
  }

  async function handleQuickAddActivePeer() {
    if (!client || !activePeer || activePeerAddingFriend || activePeerFriendRequested) return;
    setActivePeerAddingFriend(true);
    try {
      const greeting = lastFailedDmText.trim()
        ? lastFailedDmText.trim().slice(0, 60)
        : "你好，我们在同一个社群，想添加你为好友";
      await client.contact.addContact({
        targetValue: activePeer.id,
        channel: 10 as never,
        message: greeting,
      });
      setActivePeerFriendRequested(true);
      setToast(`已向 ${activePeer.name} 发送好友申请`);
    } catch (err) {
      setToast(err instanceof Error ? `发送好友申请失败：${err.message}` : "发送好友申请失败");
    } finally {
      setActivePeerAddingFriend(false);
    }
  }

  async function translateDm(peerId: string, msgId: string, text: string) {
    try {
      const translated = await bridgeTranslate(client, text, "zh");
      setPeers((prev) =>
        prev.map((p) =>
          p.id === peerId
            ? {
                ...p,
                msgs: p.msgs.map((m) =>
                  m.id === msgId ? { ...m, trans: translated, hideTrans: false } : m,
                ),
              }
            : p,
        ),
      );
    } catch (err) {
      setToast(err instanceof Error ? `翻译失败：${err.message}` : "翻译失败");
    }
  }

  async function recallDm(peerId: string, msgId: string) {
    const peer = peers.find((p) => p.id === peerId);
    const msg = peer?.msgs.find((m) => m.id === msgId);
    if (client && peer?.conversationId && msg?.serverMsgId) {
      try {
        await client.message.recallMessage(msg.serverMsgId, peer.conversationId, peer.id);
      } catch (err) {
        setToast(err instanceof Error ? `撤回失败：${err.message}` : "撤回失败");
        return;
      }
    }
    setPeers((prev) =>
      prev.map((p) =>
        p.id === peerId
          ? {
              ...p,
              msgs: p.msgs.map((m) =>
                m.id === msgId ? { ...m, recalled: true, text: "你撤回了一条消息" } : m,
              ),
            }
          : p,
      ),
    );
  }

  async function startCall(kind: "语音" | "视频") {
    if (!activePeer) return;
    if (!client) {
      setToast("尚未连接服务器，无法发起通话");
      return;
    }
    if (activeCall) {
      setToast("请先结束当前通话");
      return;
    }
    if (joinedRoom) {
      setToast("请先退出语音房，再发起 1 对 1 通话");
      return;
    }
    // 连点两次会重复发起邀请；邀请返回前用同步 ref 拦住第二次。
    if (callStartingRef.current) return;
    callStartingRef.current = true;
    try {
      // SDK 只接受 VOICE/VIDEO 枚举；小写 audio/video 会被服务端拒绝。
      const requestId = createRequestId("call");
      const res = await client.rtc.invite({
        callId: requestId,
        targetId: activePeer.id,
        callType: kind === "视频" ? "VIDEO" : "VOICE",
      });
      setActiveCall({
        ...outgoingCallFromView(res, activePeer.id, activePeer.name),
        callId: res.callId || requestId,
      });
    } catch (err) {
      setToast(err instanceof Error ? `发起通话失败：${err.message}` : "发起通话失败");
    } finally {
      callStartingRef.current = false;
    }
  }

  async function handleCancelSentFriendReq(id: string) {
    if (!client || cancellingReqId) return;
    setCancellingReqId(id);
    try {
      await client.contact.cancelFriendRequest(id);
      setSentFriendRequests((prev) =>
        prev.map((item) => (item.id === id ? { ...item, status: 4 } : item)),
      );
      setToast("已撤回该好友申请");
    } catch (err) {
      setToast(err instanceof Error ? `撤回失败：${err.message}` : "撤回好友申请失败");
    } finally {
      setCancellingReqId(null);
    }
  }

  async function handleFriendReq(id: string, accept: boolean) {
    const req = friendRequests.find((r) => r.id === id);
    if (client) {
      try {
        if (accept) {
          await client.contact.acceptFriendRequest(id);
        } else {
          await client.contact.rejectFriendRequest(id);
        }
      } catch (err) {
        setToast(err instanceof Error ? `处理好友申请失败：${err.message}` : "处理好友申请失败");
        return;
      }
    }
    setFriendRequests((prev) => prev.filter((r) => r.id !== id));
    if (accept && req) {
      const peerId = req.requesterId || `peer_${Date.now()}`;
      setPeers((prev) => {
        const existing = prev.find((p) => p.id === peerId);
        if (existing) {
          return prev.map((p) =>
            p.id === peerId
              ? {
                  ...p,
                  name: p.name || req.name,
                  preview: p.preview || "我们已经成为好友，开始私聊吧",
                }
              : p,
          );
        }
        return [
          {
            id: peerId,
            name: req.name,
            avatar: req.name.slice(0, 1),
            color: "#10B981",
            online: false,
            unread: 0,
            pinned: false,
            preview: "我们已经成为好友，开始私聊吧",
            time: "刚刚",
            msgs: [],
          },
          ...prev,
        ];
      });
      // 刚同意成为好友，主动查一次真实在线状态（contact:presence 仅推后续变更），并补齐缺失昵称/头像
      if (client && req.requesterId) {
        void client.online
          .checkOnlineStatus(req.requesterId)
          .then((res) => {
            if (!res) return;
            const nextOnline = Boolean(res.isOnline);
            setPeers((prev) =>
              prev.map((p) => (p.id === peerId ? { ...p, online: nextOnline } : p)),
            );
          })
          .catch(() => {});
        if (!req.name?.trim() || req.name.trim() === peerId) {
          void resolveUserProfiles(client, [req.requesterId])
            .then((map) => {
              const resolved = map.get(req.requesterId);
              if (!resolved) return;
              const liveNick =
                resolved.nickname?.trim() && resolved.nickname.trim() !== peerId
                  ? resolved.nickname.trim()
                  : undefined;
              if (!liveNick && !resolved.avatar) return;
              setPeers((prev) =>
                prev.map((p) => {
                  if (p.id !== peerId) return p;
                  const nextName = liveNick || p.name;
                  return {
                    ...p,
                    name: nextName,
                    avatar: Array.from(nextName.trim())[0] || p.avatar,
                    avatarUrl: resolved.avatar || p.avatarUrl,
                  };
                }),
              );
            })
            .catch(() => {});
        }
      }
      if (activePeerId === peerId) {
        setActivePeerIsFriend(true);
        setActivePeerDmBlocked(false);
      }
      setToast(`已添加 ${req.name} 为好友`);
    }
  }

  async function submitAddFriend() {
    const target = friendInput.trim();
    if (!target) return;
    if (client) {
      try {
        await client.contact.addContact({
          targetValue: target,
          channel: 0 as never,
          message: `来自奇点俱乐部的 ${profile.name} 请求添加你为好友`,
        });
      } catch (err) {
        setToast(err instanceof Error ? `发送申请失败：${err.message}` : "发送好友申请失败");
        return;
      }
    }
    setAddFriendOpen(false);
    setFriendInput("");
    setToast(`已向「${target}」发送好友申请`);
  }

  async function handleJoinRequest(reqId: string, approve: boolean) {
    const req = joinRequests.find((r) => r.id === reqId);
    if (client && activeCosmosKey && req?.numericRequestId) {
      try {
        if (approve) {
          await client.cmty.approveJoin(activeCosmosKey, req.numericRequestId);
        } else {
          await client.cmty.rejectJoin(activeCosmosKey, req.numericRequestId);
        }
      } catch (err) {
        setToast(err instanceof Error ? `审批失败：${err.message}` : "入群审批失败");
        return;
      }
    }
    setJoinRequests((prev) => prev.filter((r) => r.id !== reqId));
    if (approve && req) {
      setMembers((prev) => [
        ...prev,
        {
          id: `u_${Date.now()}`,
          name: req.name,
          avatar: req.name.slice(0, 1),
          color: "#10B981",
          roleCode: "member",
        },
      ]);
      setToast(`已同意 ${req.name} 加入社群`);
    } else if (req) {
      setToast(`已忽略 ${req.name} 的申请`);
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[60] flex justify-end bg-[rgba(12,15,23,0.28)] backdrop-blur-[4px]"
        onClick={(e) => {
          if (e.target === e.currentTarget) setDrawer(null);
        }}
      >
        <aside
          className={`flex h-full flex-col border-l border-[var(--e-border)] bg-[var(--e-surface)] shadow-[-16px_0_48px_rgba(15,18,36,0.14)] transition-[width] duration-200 ${drawerWidth}`}
        >
          <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[var(--e-border)] bg-[var(--e-glass)] px-4 backdrop-blur-xl">
            <div className="flex min-w-0 items-center gap-2.5">
              {isMessagesTab && activePeer && (
                <button
                  type="button"
                  onClick={() => setActivePeerId(null)}
                  aria-label="返回私聊列表"
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[9px] text-[var(--e-ink2)] transition hover:bg-[var(--e-hover)]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              )}
              {isMessagesTab && activePeer ? (
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="relative shrink-0">
                    <MistoAvatar
                      src={activePeer.avatarUrl}
                      fallback={activePeer.avatar}
                      bg={activePeer.color}
                      alt={activePeer.name}
                      className="h-9 w-9 rounded-full text-[13px] shadow-sm"
                    />
                    {activePeer.online && (
                      <span className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-[var(--e-surface)] bg-[var(--e-online)]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold text-[var(--e-ink)]">
                      {activePeer.name}
                    </div>
                    <div className="text-[11px] text-[var(--e-muted)]">
                      {activePeer.online ? t.drawer.onlineDm : t.drawer.offline}
                    </div>
                  </div>
                </div>
              ) : (
                <span className="text-[15px] font-semibold tracking-tight text-[var(--e-ink)]">
                  {drawer === "messages"
                    ? t.drawer.messages
                    : drawer === "contacts"
                      ? t.drawer.contacts
                      : drawer === "notifications"
                        ? t.drawer.notifications
                        : t.drawer.settings}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {isMessagesTab && activePeer && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const nextPin = !activePeer.pinned;
                      if (client && activePeer.conversationId) {
                        try {
                          await client.conversation.pinConversation(
                            activePeer.conversationId,
                            nextPin,
                          );
                        } catch (err) {
                          setToast(err instanceof Error ? `置顶失败：${err.message}` : "置顶失败");
                          return;
                        }
                      }
                      setPeers((prev) =>
                        prev.map((p) => (p.id === activePeer.id ? { ...p, pinned: nextPin } : p)),
                      );
                      setToast(nextPin ? "已置顶该私聊会话" : "已取消置顶");
                    }}
                    title={activePeer.pinned ? "取消置顶会话" : "置顶会话"}
                    aria-label={activePeer.pinned ? "取消置顶" : "置顶会话"}
                    className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] transition hover:bg-[var(--e-hover)] ${
                      activePeer.pinned
                        ? "text-[var(--e-accent)]"
                        : "text-[var(--e-ink2)] hover:text-[var(--e-accent)]"
                    }`}
                  >
                    <Pin className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCall("语音")}
                    title="发起语音通话"
                    aria-label="语音通话"
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] text-[var(--e-ink2)] transition hover:bg-[var(--e-hover)] hover:text-[var(--e-accent)]"
                  >
                    <Phone className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCall("视频")}
                    title="发起视频通话"
                    aria-label="视频通话"
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] text-[var(--e-ink2)] transition hover:bg-[var(--e-hover)] hover:text-[var(--e-accent)]"
                  >
                    <Video className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenReport({
                        label: `私聊对象：${activePeer.name}`,
                        kind: "user",
                        targetId: activePeer.id,
                        blockUserId: activePeer.id,
                        blockUserName: activePeer.name,
                      })
                    }
                    title="举报该用户"
                    aria-label="举报"
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] text-[var(--e-ink2)] transition hover:bg-[var(--e-hover)] hover:text-[var(--e-amber)]"
                  >
                    <Flag className="h-4 w-4" />
                  </button>
                  <span className="mx-0.5 h-4 w-px bg-[var(--e-border)]" />
                </>
              )}
              {isMessagesTab && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  aria-label={expanded ? "收窄私聊面板" : "加宽私聊面板"}
                  title={expanded ? "收窄面板" : "加宽面板"}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] text-[var(--e-ink2)] transition hover:bg-[var(--e-hover)]"
                >
                  {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDrawer(null)}
                aria-label="关闭抽屉"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] text-[var(--e-ink2)] transition hover:bg-[var(--e-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* 1 对 1 私聊列表 */}
          {drawer === "messages" && !activePeer && (
            <div className="flex flex-1 flex-col overflow-hidden bg-[var(--e-bg)]">
              <div className="p-4 pb-2.5">
                <div className="flex items-center gap-2 rounded-[11px] border border-[var(--e-border)] bg-[var(--e-surface)] px-3 shadow-[0_1px_3px_rgba(20,22,31,0.03)] focus-within:border-[var(--e-accent)]">
                  <Search className="h-3.5 w-3.5 text-[var(--e-muted)]" />
                  <input
                    value={dmSearch}
                    onChange={(e) => setDmSearch(e.target.value)}
                    placeholder="搜索好友或最近消息…"
                    className="h-9 flex-1 bg-transparent text-[13px] text-[var(--e-ink)] outline-none placeholder:text-[var(--e-muted)]"
                  />
                </div>
              </div>

              <div className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
                {filteredPeers.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <p className="text-[13px] font-medium text-[var(--e-ink2)]">暂无私聊会话</p>
                    <p className="mt-1 text-[12px] text-[var(--e-muted)]">
                      可从右上角「联系人」选择好友发起 1 对 1 私聊
                    </p>
                  </div>
                ) : (
                  filteredPeers.map((peer) => (
                    <button
                      key={peer.id}
                      type="button"
                      onClick={() => void openPeerChat(peer.id)}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-[13px] border border-transparent bg-transparent px-3 py-3 text-left transition hover:border-[var(--e-border)] hover:bg-[var(--e-surface)] hover:shadow-[0_4px_14px_rgba(20,22,31,0.04)]"
                    >
                      <div className="relative shrink-0">
                        <MistoAvatar
                          src={peer.avatarUrl}
                          fallback={peer.avatar}
                          bg={peer.color}
                          alt={peer.name}
                          className="h-11 w-11 rounded-full text-[14px] shadow-sm"
                        />
                        {peer.online && (
                          <span className="absolute right-0 bottom-0 h-3 w-3 rounded-full border-2 border-[var(--e-surface)] bg-[var(--e-online)]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-[13.5px] font-semibold text-[var(--e-ink)]">
                              {peer.name}
                            </span>
                            {peer.pinned && (
                              <span className="shrink-0 rounded-[5px] bg-[var(--e-active)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-accent)]">
                                置顶
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-[11px] tabular-nums text-[var(--e-muted)]">
                            {peer.time}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="truncate text-[12.5px] text-[var(--e-muted)]">
                            {formatMessagePreview(peer.preview, locale)}
                          </span>
                          {peer.unread > 0 && (
                            <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--e-accent)] px-1.5 text-[10.5px] font-semibold text-white">
                              {peer.unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* 1 对 1 私聊对话流 */}
          {drawer === "messages" && activePeer && (
            <div className="flex flex-1 flex-col overflow-hidden bg-[var(--e-bg)]">
              {antiFraudVisible && (
                <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[rgba(217,119,6,0.18)] bg-[rgba(217,119,6,0.07)] px-4 py-2 text-[11.5px] text-[var(--e-ink2)]">
                  <span>安全提示：请勿向对方转账、汇款或泄露验证码。</span>
                  <button
                    type="button"
                    onClick={() => setAntiFraudVisible(false)}
                    aria-label="关闭提醒"
                    className="shrink-0 cursor-pointer rounded p-0.5 text-[var(--e-muted)] transition hover:bg-[rgba(217,119,6,0.12)] hover:text-[var(--e-ink)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {activePeerIsFriend === false && (
                <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[var(--e-accent)]/20 bg-[var(--e-active)]/60 px-4 py-2 text-[11.5px] text-[var(--e-ink2)]">
                  <span className="min-w-0 flex-1">
                    {lastFailedDmText
                      ? "对方不允许非好友私信，添加好友后即可继续聊天。"
                      : "对方还不是你的好友，如无法发送消息可先添加好友。"}
                  </span>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={activePeerAddingFriend || activePeerFriendRequested}
                    onClick={() => void handleQuickAddActivePeer()}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>
                      {activePeerFriendRequested
                        ? "已发送申请"
                        : activePeerAddingFriend
                          ? "发送中…"
                          : "发送好友申请"}
                    </span>
                  </Button>
                </div>
              )}
              <div
                ref={dmScrollRef}
                onWheel={() => {
                  dmStickToBottomUntilRef.current = 0;
                }}
                onTouchStart={() => {
                  dmStickToBottomUntilRef.current = 0;
                }}
                className="flex-1 space-y-4 overflow-y-auto px-4 py-4"
              >

                {activePeer.msgs.length > 0 && dmHasMore[activePeer.id] && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={dmLoadingOlder}
                      onClick={() => void loadOlderDm()}
                      className="cursor-pointer rounded-full border border-[var(--e-border)] bg-[var(--e-surface)] px-3 py-1 text-[11px] font-medium text-[var(--e-accent)] transition hover:bg-[var(--e-active)] disabled:opacity-60"
                    >
                      {dmLoadingOlder ? "加载中…" : "加载更早消息"}
                    </button>
                  </div>
                )}

                {activePeer.msgs.length === 0 ? (
                  <div className="py-16 text-center text-[12.5px] text-[var(--e-muted)]">
                    还没有聊天记录，发一句问候吧
                  </div>
                ) : (
                  activePeer.msgs.map((m, idx) => {
                    const isMe = m.from === "me";
                    const prevMsg = idx > 0 ? activePeer.msgs[idx - 1] : null;
                    const curDateKey = getDateKey(m.sentAtMs);
                    const showDateDivider =
                      Boolean(curDateKey) &&
                      (!prevMsg || getDateKey(prevMsg.sentAtMs) !== curDateKey);
                    const isDmHighlighted = Boolean(
                      highlightedDmMsgId &&
                        (highlightedDmMsgId === m.id ||
                          (m.serverMsgId && highlightedDmMsgId === m.serverMsgId)),
                    );
                    return (
                      <Fragment key={m.id}>
                        {showDateDivider && (
                          <div className="flex items-center gap-2.5 py-0.5">
                            <span className="h-px flex-1 bg-[var(--e-border)]" />
                            <span className="shrink-0 rounded-full bg-[var(--e-subtle)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--e-muted)]">
                              {formatDateDivider(m.sentAtMs)}
                            </span>
                            <span className="h-px flex-1 bg-[var(--e-border)]" />
                          </div>
                        )}
                        <div
                          data-dm-msg-id={m.id}
                          data-dm-server-msg-id={m.serverMsgId || ""}
                          className={`group flex items-end gap-2.5 rounded-[14px] p-1 -mx-1 transition-colors duration-500 ${
                            isMe ? "flex-row-reverse" : "flex-row"
                          } ${isDmHighlighted ? "bg-[var(--e-active)] ring-1 ring-[var(--e-accent)]/40" : ""}`}
                        >
                        {!isMe && (
                          <span
                            className="mb-5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold text-white shadow-sm"
                            style={{ background: activePeer.color }}
                          >
                            {activePeer.avatar}
                          </span>
                        )}

                        <div
                          className={`flex max-w-[78%] flex-col ${isMe ? "items-end" : "items-start"}`}
                        >
                          {(() => {
                            if (m.callKind) {
                              const missedCall = m.callStatus === 2 || m.callStatus === 3;
                              return (
                                <div className="flex items-center gap-2 rounded-[12px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3 py-2 text-[12.5px] text-[var(--e-ink2)]">
                                  {m.callKind === "视频" ? (
                                    <Video
                                      className={`h-4 w-4 shrink-0 ${missedCall ? "text-[var(--e-danger)]" : ""}`}
                                    />
                                  ) : (
                                    <Phone
                                      className={`h-4 w-4 shrink-0 ${missedCall ? "text-[var(--e-danger)]" : ""}`}
                                    />
                                  )}
                                  <span className="break-words">{m.text}</span>
                                </div>
                              );
                            }
                            const legacyImgMatch =
                              !m.recalled && !m.imageUrl && !m.thumbnailUrl
                                ? m.text
                                    .trim()
                                    .match(
                                      /^!\[([^\]]*)\]\((blob:[^)\s]+|https?:\/\/[^)\s]+|\/[^)\s]+)\)$/,
                                    )
                                : null;
                            const resolvedImgUrl = !m.recalled
                              ? m.imageUrl || m.thumbnailUrl || legacyImgMatch?.[2] || ""
                              : "";
                            if (resolvedImgUrl) {
                              const localFallback =
                                localDmImageUrlsRef.current.get(m.id) ??
                                (m.serverMsgId
                                  ? localDmImageUrlsRef.current.get(m.serverMsgId)
                                  : undefined);
                              // 原图元数据缺失但缩略图单独加密时，退回缩略图，避免拿原图 URL 配缩略图密钥导致解密失败
                              const attachment = resolveDmImageAttachment(m);
                              const downloadUrl = attachment?.url || resolvedImgUrl;
                              const encryption = attachment?.encryption;
                              const attachmentRole = attachment?.role ?? "originalUrl";
                              const isEncrypted = Boolean(encryption);
                              const retrySend = () => {
                                const pendingImg = pendingDmImageFilesRef.current.get(m.id);
                                if (pendingImg) {
                                  void sendDmImage(pendingImg.file, m.id);
                                  return;
                                }
                                void sendDm(m.id, m.text, m.quote, m.replyToId);
                              };
                              const reloadRemote = async (): Promise<string | null> => {
                                if (!client || !activePeer.conversationId || !m.serverMsgId) {
                                  return null;
                                }
                                try {
                                  // 新消息首帧可能还没 conversationSeq，先从本地消息库补齐再下载
                                  const conversationSeq = await resolveChatAttachmentSeq(
                                    client,
                                    activePeer.conversationId,
                                    m.serverMsgId,
                                    m.seq,
                                  );
                                  if (!conversationSeq) return null;
                                  const bytes = await client.attachment.downloadChatAttachment({
                                    conversationId: activePeer.conversationId,
                                    serverMsgId: m.serverMsgId,
                                    conversationSeq,
                                    role: attachmentRole,
                                    url: downloadUrl,
                                    kind: "image",
                                    ...(encryption ? { encryption } : {}),
                                  });
                                  if (bytes && bytes.byteLength > 0) {
                                    const copy = new Uint8Array(bytes.byteLength);
                                    copy.set(bytes);
                                    return URL.createObjectURL(
                                      new Blob([copy], {
                                        type: encryption?.mimeType || "image/*",
                                      }),
                                    );
                                  }
                                } catch {
                                  /* 加密图失败由占位卡提示重拉，明文图回退防缓存重试 */
                                }
                                return null;
                              };
                              return (
                                <div className={`flex flex-col gap-1 ${isMe ? "items-end" : "items-start"}`}>
                                  {m.quote && !m.recalled && (
                                    <button
                                      type="button"
                                      title="点击定位到被引用消息"
                                      onClick={() =>
                                        void jumpToDmMessage({
                                          replyToId: m.replyToId,
                                          quote: m.quote,
                                          fromIndex: idx,
                                        })
                                      }
                                      className="inline-flex max-w-[228px] cursor-pointer items-center gap-1.5 rounded-[9px] border-l-2 border-[var(--e-accent)] bg-[var(--e-subtle)] px-2.5 py-1 text-left text-[11.5px] text-[var(--e-muted)] transition hover:bg-[var(--e-active)] hover:text-[var(--e-ink)]"
                                    >
                                      <CornerUpLeft className="h-3 w-3 shrink-0 text-[var(--e-accent)]" />
                                      <span className="truncate">{m.quote}</span>
                                    </button>
                                  )}
                                  <div className="flex items-center gap-1.5">
                                    <div className="overflow-hidden rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface)] p-1 shadow-[0_2px_10px_rgba(20,22,31,0.04)]">
                                      <ChatImageBubble
                                        src={downloadUrl}
                                        localFallbackUrl={localFallback}
                                        preferSdkDownload={isEncrypted}
                                        alt={formatMessagePreview("[图片]", locale)}
                                        sendStatus={m.status}
                                        sendError={m.errorText}
                                        onRetrySend={isMe ? retrySend : undefined}
                                        onReloadRemote={reloadRemote}
                                        reloadKey={m.seq ?? 0}
                                        maxClassName="max-h-[240px] max-w-[220px]"
                                        onImageLoad={() => {
                                          const el = dmScrollRef.current;
                                          if (!el || skipDmAutoScrollRef.current) return;
                                          if (
                                            Date.now() < dmStickToBottomUntilRef.current ||
                                            el.scrollHeight - el.scrollTop - el.clientHeight < 480
                                          ) {
                                            el.scrollTop = el.scrollHeight;
                                          }
                                        }}
                                      />
                                    </div>
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <div className="flex items-center gap-1.5">
                                {isMe && m.status === "failed" && (
                                  <button
                                    type="button"
                                    title={
                                      m.errorText
                                        ? `发送失败：${m.errorText}（点击重发）`
                                        : "发送失败，点击重发"
                                    }
                                    onClick={() => void sendDm(m.id, m.text, m.quote, m.replyToId)}
                                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[var(--e-danger-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--e-danger)] transition hover:bg-[var(--e-danger)] hover:text-white"
                                  >
                                    <AlertCircle className="h-3 w-3" />
                                    <span>重发</span>
                                  </button>
                                )}
                                <div
                                  className={`rounded-[16px] px-3.5 py-2.5 text-[13.5px] leading-relaxed shadow-[0_2px_10px_rgba(20,22,31,0.04)] ${
                                    m.recalled
                                      ? "rounded-[12px] bg-[var(--e-subtle)] text-[12.5px] italic text-[var(--e-muted)] shadow-none"
                                      : isMe
                                        ? `rounded-tr-[5px] bg-[var(--e-accent)] text-[var(--e-accent-fg)] ${m.status === "sending" ? "opacity-75" : ""} ${m.status === "failed" ? "ring-1 ring-[var(--e-danger)]/60" : ""}`
                                        : "rounded-tl-[5px] border border-[var(--e-border)] bg-[var(--e-surface)] text-[var(--e-ink)]"
                                  }`}
                                >
                                  {m.quote && !m.recalled && (
                                    <button
                                      type="button"
                                      title="点击定位到被引用消息"
                                      onClick={() =>
                                        void jumpToDmMessage({
                                          replyToId: m.replyToId,
                                          quote: m.quote,
                                          fromIndex: idx,
                                        })
                                      }
                                      className={`mb-1.5 flex max-w-full cursor-pointer items-center gap-1.5 rounded-[9px] border-l-2 px-2.5 py-1 text-left text-[11.5px] transition ${
                                        isMe
                                          ? "border-white/75 bg-white/15 text-white/90 hover:bg-white/25"
                                          : "border-[var(--e-accent)] bg-[var(--e-subtle)] text-[var(--e-muted)] hover:bg-[var(--e-active)] hover:text-[var(--e-ink)]"
                                      }`}
                                    >
                                      <CornerUpLeft className="h-3 w-3 shrink-0" />
                                      <span className="truncate">{m.quote}</span>
                                    </button>
                                  )}
                                  <div className="whitespace-pre-wrap break-words">{m.text}</div>
                                  {m.trans && !m.hideTrans && !m.recalled && (
                                    <div
                                      className={`mt-2 border-t pt-1.5 text-[12px] leading-relaxed ${
                                        isMe
                                          ? "border-white/20 text-white/90"
                                          : "border-[var(--e-border)] text-[var(--e-ink2)]"
                                      }`}
                                    >
                                      {m.trans}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })()}

                          {m.status === "sending" && (
                            <span className="mt-1 px-1 text-[10.5px] text-[var(--e-muted)]">
                              发送中…
                            </span>
                          )}

                          <div
                            className={`mt-1 flex h-5 items-center gap-2 px-1 text-[11px] text-[var(--e-muted)] ${
                              isMe ? "flex-row-reverse" : "flex-row"
                            }`}
                          >
                            <span className="tabular-nums">{m.time}</span>
                            {!m.recalled && !m.callKind && (
                              <div className="flex items-center gap-1 rounded-full border border-[var(--e-border)] bg-[var(--e-surface)] px-1.5 py-0.5 opacity-0 shadow-sm transition group-hover:opacity-100">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const myDisplayName = user?.nickname || profile.name || "我";
                                    const isImg = Boolean(m.imageUrl || m.thumbnailUrl);
                                    setDmReplyTarget({
                                      id: m.id,
                                      serverMsgId: m.serverMsgId,
                                      seq: m.seq,
                                      author: isMe ? myDisplayName : activePeer.name,
                                      preview: isImg
                                        ? formatMessagePreview("[图片]", locale)
                                        : m.text.replace(/\s+/g, " ").trim().slice(0, 48),
                                      messageType: isImg ? 1 : 0,
                                    });
                                  }}
                                  className="inline-flex cursor-pointer items-center gap-0.5 px-1 text-[11px] text-[var(--e-ink2)] hover:text-[var(--e-accent)]"
                                >
                                  <CornerUpLeft className="h-3 w-3" />
                                  <span>回复</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void translateDm(activePeer.id, m.id, m.text)}
                                  className="inline-flex cursor-pointer items-center gap-0.5 px-1 text-[11px] text-[var(--e-ink2)] hover:text-[var(--e-accent)]"
                                >
                                  <Languages className="h-3 w-3" />
                                  <span>翻译</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(m.text);
                                    setToast("已复制消息");
                                  }}
                                  className="inline-flex cursor-pointer items-center gap-0.5 px-1 text-[11px] text-[var(--e-ink2)] hover:text-[var(--e-ink)]"
                                >
                                  <Copy className="h-3 w-3" />
                                  <span>复制</span>
                                </button>
                                {isMe ? (
                                  <button
                                    type="button"
                                    onClick={() => void recallDm(activePeer.id, m.id)}
                                    className="inline-flex cursor-pointer items-center gap-0.5 px-1 text-[11px] text-[var(--e-ink2)] hover:text-[var(--e-danger)]"
                                  >
                                    <Undo2 className="h-3 w-3" />
                                    <span>撤回</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenReport({
                                        label: `${activePeer.name} 的私聊消息`,
                                        kind: "user",
                                        targetId: activePeer.id,
                                        messageIds: m.serverMsgId ? [m.serverMsgId] : undefined,
                                        blockUserId: activePeer.id,
                                        blockUserName: activePeer.name,
                                      })
                                    }
                                    className="inline-flex cursor-pointer items-center gap-0.5 px-1 text-[11px] text-[var(--e-ink2)] hover:text-[var(--e-danger)]"
                                  >
                                    <Flag className="h-3 w-3" />
                                    <span>举报</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      </Fragment>
                    );
                  })
                )}
              </div>

              <div className="shrink-0 border-t border-[var(--e-border)] bg-[var(--e-surface)] p-3.5">
                {activePeerDmBlocked ? (
                  <div className="flex items-center justify-between gap-2 rounded-[13px] border border-[var(--e-accent)]/25 bg-[var(--e-active)]/50 px-3.5 py-2.5 text-[12px] text-[var(--e-ink2)]">
                    <span className="min-w-0 flex-1">
                      对方不允许非好友私信，添加好友后即可继续聊天
                    </span>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={activePeerAddingFriend || activePeerFriendRequested}
                      onClick={() => void handleQuickAddActivePeer()}
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>
                        {activePeerFriendRequested
                          ? "已发送申请"
                          : activePeerAddingFriend
                            ? "发送中…"
                            : "发送好友申请"}
                      </span>
                    </Button>
                  </div>
                ) : (
                <div className="space-y-2">
                  {dmReplyTarget && (
                    <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3 py-1.5 text-[11.5px]">
                      <button
                        type="button"
                        title="点击定位到被引用消息"
                        onClick={() =>
                          void jumpToDmMessage({
                            replyToId: dmReplyTarget.serverMsgId || dmReplyTarget.id,
                            quote: formatReplyQuoteLabel(dmReplyTarget.author, dmReplyTarget.preview),
                          })
                        }
                        className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-[var(--e-ink2)] transition hover:text-[var(--e-accent)]"
                      >
                        <CornerUpLeft className="h-3 w-3 shrink-0 text-[var(--e-accent)]" />
                        <span className="truncate">
                          回复 {formatReplyQuoteLabel(dmReplyTarget.author, dmReplyTarget.preview)}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label="取消引用回复"
                        onClick={() => setDmReplyTarget(null)}
                        className="cursor-pointer text-[var(--e-muted)] hover:text-[var(--e-ink)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                <div className="flex items-center gap-1.5 rounded-[13px] border border-[var(--e-border-strong)] bg-[var(--e-bg)] p-1.5 pl-2.5 transition focus-within:border-[var(--e-accent)] focus-within:bg-[var(--e-surface)]">
                  <input
                    ref={dmImageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      void sendDmImage(file);
                    }}
                  />
                  <button
                    type="button"
                    aria-label="发送图片"
                    title="发送图片（也可直接粘贴截图）"
                    disabled={dmUploadingImg}
                    onClick={() => dmImageInputRef.current?.click()}
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--e-muted)] transition hover:bg-[var(--e-hover)] hover:text-[var(--e-ink)] disabled:opacity-50"
                  >
                    <ImageIcon className="h-4 w-4" />
                  </button>
                  <input
                    value={dmDraft}
                    onChange={(e) => setDmDraft(e.target.value)}
                    onPaste={(e) => {
                      // 截图在剪贴板里是文件而非文本；命中图片时立即走加密上传链路发送
                      const files = getClipboardImageFiles(e.clipboardData);
                      if (files.length === 0) return;
                      e.preventDefault();
                      for (const file of files) {
                        void sendDmImage(normalizeClipboardImageFile(file));
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendDm();
                      }
                    }}
                    placeholder={`发消息给 ${activePeer.name}…`}
                    className="h-9 min-w-0 flex-1 bg-transparent text-[13.5px] text-[var(--e-ink)] outline-none placeholder:text-[var(--e-muted)]"
                  />
                  <Button
                    variant="primary"
                    size="md"
                    disabled={!dmDraft.trim() || dmUploadingImg}
                    onClick={() => void sendDm()}
                    className="h-9 shrink-0 rounded-[10px] px-3.5"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>发送</span>
                  </Button>
                </div>
                </div>
                )}
              </div>
            </div>
          )}

          {/* 联系人（纯个人好友，无群聊） */}
          {drawer === "contacts" && (
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              <div className="flex items-center gap-2">
                <Button variant="primary" size="sm" onClick={() => setAddFriendOpen(true)}>
                  <UserPlus className="h-3.5 w-3.5" />
                  添加好友
                </Button>
                <Button
                  variant="glass"
                  size="sm"
                  onClick={() => {
                    const uid = user?.userId || "";
                    void navigator.clipboard?.writeText(
                      `${window.location.origin}/login${uid ? `?invite=${uid}` : ""}`,
                    );
                    setToast("已复制我的个人邀请链接");
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制邀请链接
                </Button>
              </div>

              {/* 好友申请（收到的 + 我发出的） */}
              <div className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-subtle)] p-3">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 rounded-[9px] bg-[var(--e-bg)] p-0.5 text-[11.5px]">
                    <button
                      type="button"
                      onClick={() => setFriendReqTab("received")}
                      className={`cursor-pointer rounded-[7px] px-2.5 py-1 font-medium transition ${
                        friendReqTab === "received"
                          ? "bg-[var(--e-surface)] text-[var(--e-ink)] shadow-xs"
                          : "text-[var(--e-muted)] hover:text-[var(--e-ink)]"
                      }`}
                    >
                      收到的{friendRequests.length > 0 ? ` (${friendRequests.length})` : ""}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFriendReqTab("sent")}
                      className={`cursor-pointer rounded-[7px] px-2.5 py-1 font-medium transition ${
                        friendReqTab === "sent"
                          ? "bg-[var(--e-surface)] text-[var(--e-ink)] shadow-xs"
                          : "text-[var(--e-muted)] hover:text-[var(--e-ink)]"
                      }`}
                    >
                      我发出的{sentFriendRequests.length > 0 ? ` (${sentFriendRequests.length})` : ""}
                    </button>
                  </div>
                </div>

                {friendReqTab === "received" ? (
                  friendRequests.length === 0 ? (
                    <div className="py-3 text-center text-[11.5px] text-[var(--e-muted)]">
                      暂无待处理的好友申请
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {friendRequests.map((req) => (
                        <div
                          key={req.id}
                          className="rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface)] p-2.5"
                        >
                          <div className="text-[13px] font-semibold text-[var(--e-ink)]">{req.name}</div>
                          <p className="mt-0.5 text-[12px] text-[var(--e-muted)]">{req.note}</p>
                          <div className="mt-2 flex justify-end gap-1.5">
                            <Button variant="ghost" size="sm" onClick={() => handleFriendReq(req.id, false)}>
                              忽略
                            </Button>
                            <Button variant="primary" size="sm" onClick={() => handleFriendReq(req.id, true)}>
                              同意
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : sentFriendRequests.length === 0 ? (
                  <div className="py-3 text-center text-[11.5px] text-[var(--e-muted)]">
                    你还没有发出好友申请
                  </div>
                ) : (
                  <div className="space-y-2">
                    {sentFriendRequests.map((req) => {
                      const statusLabel =
                        req.status === 0
                          ? "等待对方验证"
                          : req.status === 1
                            ? "已通过"
                            : req.status === 2
                              ? "已拒绝"
                              : req.status === 3
                                ? "已过期"
                                : "已撤回";
                      const statusClass =
                        req.status === 1
                          ? "bg-[var(--e-success-soft)] text-[var(--e-success)]"
                          : req.status === 2
                            ? "bg-[var(--e-danger-soft)] text-[var(--e-danger)]"
                            : req.status === 0
                              ? "bg-[var(--e-active)] text-[var(--e-accent)]"
                              : "bg-[var(--e-subtle)] text-[var(--e-muted)]";
                      return (
                        <div
                          key={req.id}
                          className="rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface)] p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[13px] font-semibold text-[var(--e-ink)]">
                              {req.name}
                            </span>
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${statusClass}`}>
                              {statusLabel}
                            </span>
                          </div>
                          {req.note && (
                            <p className="mt-0.5 truncate text-[12px] text-[var(--e-muted)]">
                              附言：{req.note}
                            </p>
                          )}
                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <span className="text-[10.5px] text-[var(--e-muted)]">{req.time}</span>
                            {req.status === 0 && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={cancellingReqId === req.id}
                                onClick={() => void handleCancelSentFriendReq(req.id)}
                              >
                                {cancellingReqId === req.id ? "撤回中…" : "撤回申请"}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-2 text-[12px] font-semibold text-[var(--e-muted)]">
                  我的好友（{peers.filter((p) => !blockedNameSet.has(p.id) && !blockedNameSet.has(p.name)).length}）
                </div>
                <div className="space-y-1">
                  {peers
                    .filter((p) => !blockedNameSet.has(p.id) && !blockedNameSet.has(p.name))
                    .map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-[10px] px-2.5 py-2 hover:bg-[var(--e-hover)]"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-semibold text-white"
                            style={{ background: p.color }}
                          >
                            {p.avatar}
                          </span>
                          <div>
                            <div className="text-[13px] font-medium text-[var(--e-ink)]">{p.name}</div>
                            <div className="text-[11px] text-[var(--e-muted)]">
                              {p.online ? "在线" : "离线"}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            title={t.drawer.editRemarkTitle}
                            onClick={() => {
                              setRemarkTarget({ id: p.id, name: p.name });
                              setRemarkDraft(p.name);
                            }}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            title={t.drawer.deleteFriendTitle}
                            onClick={() => setDeleteFriendTarget({ id: p.id, name: p.name })}
                          >
                            <Trash2 className="h-3 w-3 text-[var(--e-danger)]" />
                          </Button>
                          <Button
                            variant="soft"
                            size="sm"
                            onClick={() => {
                              setDrawer("messages");
                              openPeerChat(p.id);
                            }}
                          >
                            {t.drawer.chatBtn}
                          </Button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}

          {/* 通知中心（汇总未读私聊、未读频道、好友/入群申请与服务端站内通知） */}
          {drawer === "notifications" && (() => {
            const unreadPeers = peers.filter((p) => p.unread > 0);
            const unreadChannels = channels.filter((c) => (c.unread ?? 0) > 0);
            return (
            <div className="flex-1 space-y-3 overflow-y-auto bg-[var(--e-bg)] p-4">
              {/* 1. 未读消息提醒（私聊 + 频道，点击直达） */}
              {(unreadPeers.length > 0 || unreadChannels.length > 0) && (
                <div className="rounded-[16px] bg-[var(--e-surface)] p-3.5 shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[var(--e-ink)]">
                      未读消息提醒
                    </span>
                    <span className="text-[11px] text-[var(--e-muted)]">点击直达会话</span>
                  </div>
                  <div className="space-y-2">
                    {unreadPeers.map((peer) => (
                      <button
                        key={`dm_${peer.id}`}
                        type="button"
                        onClick={() => {
                          setDrawer("messages");
                          openPeerChat(peer.id);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-[12px] border border-[var(--e-accent)]/25 bg-[var(--e-active)]/40 p-2.5 text-left transition hover:border-[var(--e-accent)]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-[var(--e-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-accent)]">
                              私聊
                            </span>
                            <span className="truncate text-[12.5px] font-semibold text-[var(--e-ink)]">
                              {peer.name}
                            </span>
                            <span className="text-[10.5px] text-[var(--e-muted)]">{peer.time}</span>
                          </div>
                          <p className="mt-0.5 truncate text-[12px] text-[var(--e-ink2)]">
                            {formatMessagePreview(peer.preview, locale) || "有新私聊消息"}
                          </p>
                        </div>
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--e-danger)] px-1.5 text-[10px] font-semibold text-white">
                          {peer.unread > 99 ? "99+" : peer.unread}
                        </span>
                      </button>
                    ))}
                    {unreadChannels.map((ch) => (
                      <button
                        key={`ch_${ch.id}`}
                        type="button"
                        onClick={() => {
                          setActiveChannelId(ch.id);
                          setChannels((prev) =>
                            prev.map((c) => (c.id === ch.id ? { ...c, unread: 0 } : c)),
                          );
                          setColdStart(false);
                          setHubOpen(false);
                          setDrawer(null);
                          setSpaceTab("channel");
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-[12px] border border-[var(--e-accent)]/25 bg-[var(--e-active)]/40 p-2.5 text-left transition hover:border-[var(--e-accent)]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-[var(--e-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-accent)]">
                              频道
                            </span>
                            <span className="truncate text-[12.5px] font-semibold text-[var(--e-ink)]">
                              #{ch.name}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[12px] text-[var(--e-ink2)]">
                            有 {ch.unread} 条未读频道消息
                          </p>
                        </div>
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--e-danger)] px-1.5 text-[10px] font-semibold text-white">
                          {(ch.unread ?? 0) > 99 ? "99+" : ch.unread}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. 待处理好友申请（支持直接在通知中心同意/忽略） */}
              {friendRequests.length > 0 && (
                <div className="rounded-[16px] bg-[var(--e-surface)] p-3.5 shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[var(--e-accent)]">
                      新的好友申请（{friendRequests.length}）
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setFriendReqTab("received");
                        setDrawer("contacts");
                      }}
                      className="cursor-pointer text-[11px] font-medium text-[var(--e-accent)] hover:underline"
                    >
                      查看全部申请
                    </button>
                  </div>
                  <div className="space-y-2">
                    {friendRequests.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-bg)] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-semibold text-[var(--e-ink)]">
                            {req.name}
                          </span>
                          <span className="text-[10.5px] text-[var(--e-muted)]">待处理</span>
                        </div>
                        {req.note && (
                          <p className="mt-0.5 text-[12px] text-[var(--e-muted)]">{req.note}</p>
                        )}
                        <div className="mt-2.5 flex justify-end gap-1.5">
                          <Button variant="ghost" size="sm" onClick={() => void handleFriendReq(req.id, false)}>
                            忽略
                          </Button>
                          <Button variant="primary" size="sm" onClick={() => void handleFriendReq(req.id, true)}>
                            同意
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. 入群审批（仅管理员可见） */}
              {canApproveJoin && joinRequests.length > 0 ? (
                <div className="rounded-[16px] bg-[var(--e-surface)] p-3.5 shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                  <div className="mb-2.5 text-[12px] font-semibold text-[var(--e-accent)]">
                    {t.drawer.joinApprovals}
                  </div>
                  <div className="space-y-2">
                    {joinRequests.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-bg)] p-3"
                      >
                        <div className="text-[13px] font-semibold text-[var(--e-ink)]">
                          {req.name} · {req.cosmosName}
                        </div>
                        <p className="mt-0.5 text-[12px] text-[var(--e-muted)]">{req.note}</p>
                        <div className="mt-2.5 flex justify-end gap-1.5">
                          <Button variant="ghost" size="sm" onClick={() => handleJoinRequest(req.id, false)}>
                            {t.drawer.ignore}
                          </Button>
                          <Button variant="primary" size="sm" onClick={() => handleJoinRequest(req.id, true)}>
                            {t.drawer.approve}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* 4. 服务端通知收件箱（接入 client.notification.pull / markRead / markAllRead / delete） */}
              <div className="rounded-[16px] bg-[var(--e-surface)] p-3.5 shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--e-ink)]">
                    <span>站内通知</span>
                    {notifUnreadCount > 0 && (
                      <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--e-accent)] px-1 text-[10px] font-semibold text-white">
                        {notifUnreadCount}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {notifUnreadCount > 0 && client && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={async () => {
                          try {
                            await client.notification.markAllRead();
                            setNotifItems((prev) => prev.map((n) => ({ ...n, read: true })));
                            setNotifUnreadCount(0);
                            setToast("已将全部通知标为已读");
                          } catch {
                            setToast("标记已读失败");
                          }
                        }}
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        <span>全部已读</span>
                      </Button>
                    )}
                    {client && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={notifLoading}
                        aria-label="刷新通知"
                        onClick={async () => {
                          setNotifLoading(true);
                          setNotifError("");
                          try {
                            const res = await client.notification.pull({ page: 1, size: 30 });
                            setNotifItems((res.notifications ?? []) as SystemNotifItem[]);
                            setNotifUnreadCount(res.unreadCount ?? 0);
                          } catch (err) {
                            setNotifError(err instanceof Error ? err.message : "刷新站内通知失败");
                          } finally {
                            setNotifLoading(false);
                          }
                        }}
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${notifLoading ? "animate-spin" : ""}`} />
                      </Button>
                    )}
                  </div>
                </div>

                {notifError && (
                  <div className="mb-2.5 rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-700 dark:text-amber-300">
                    站内通知同步提示：{notifError}
                  </div>
                )}

                {notifLoading && notifItems.length === 0 ? (
                  <div className="py-10 text-center text-[12px] text-[var(--e-muted)]">
                    正在同步通知…
                  </div>
                ) : notifItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <p className="text-[13px] font-medium text-[var(--e-ink2)]">
                      {t.drawer.noNotifications}
                    </p>
                    <p className="mt-1 text-[12px] text-[var(--e-muted)]">
                      {t.drawer.noNotificationsHint}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {notifItems.map((item) => {
                      const formatted = formatSystemNotification(item);
                      return (
                        <div
                          key={item.eventId}
                          onClick={async () => {
                            if (item.read || !client) return;
                            try {
                              await client.notification.markRead([item.eventId]);
                              setNotifItems((prev) =>
                                prev.map((n) =>
                                  n.eventId === item.eventId ? { ...n, read: true } : n,
                                ),
                              );
                              setNotifUnreadCount((c) => Math.max(0, c - 1));
                            } catch {
                              /* 忽略单条已读失败 */
                            }
                          }}
                          className={`group relative cursor-pointer rounded-[12px] border p-3 transition ${
                            item.read
                              ? "border-[var(--e-border)] bg-[var(--e-bg)]"
                              : "border-[var(--e-accent)]/30 bg-[var(--e-active)]/50"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              {!item.read && (
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--e-accent)]" />
                              )}
                              <span className="shrink-0 rounded bg-[var(--e-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-ink2)]">
                                {formatted.kindLabel}
                              </span>
                              <span className="truncate text-[12.5px] font-semibold text-[var(--e-ink)]">
                                {formatted.title}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="text-[10.5px] text-[var(--e-muted)]">
                                {formatShortTime(item.occurredAt)}
                              </span>
                              <button
                                type="button"
                                aria-label="删除通知"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (!client) return;
                                  try {
                                    await client.notification.delete([item.eventId]);
                                    setNotifItems((prev) =>
                                      prev.filter((n) => n.eventId !== item.eventId),
                                    );
                                    if (!item.read) {
                                      setNotifUnreadCount((c) => Math.max(0, c - 1));
                                    }
                                  } catch {
                                    setToast("删除通知失败");
                                  }
                                }}
                                className="cursor-pointer rounded p-0.5 text-[var(--e-muted)] opacity-0 transition hover:bg-[var(--e-hover)] hover:text-[var(--e-danger)] group-hover:opacity-100"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-[var(--e-ink2)]">
                            {formatted.body}
                          </p>
                          {(item.templateKey === "notification.contact.requestReceived" ||
                            (item.kind === "contact" && item.operation === "Request")) &&
                            (() => {
                              const matchedReq = friendRequests.find(
                                (r) =>
                                  (item.actor?.userId && r.requesterId === item.actor.userId) ||
                                  (formatted.actorName && r.name === formatted.actorName),
                              );
                              if (!matchedReq) return null;
                              return (
                                <div
                                  className="mt-2.5 flex justify-end gap-1.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => void handleFriendReq(matchedReq.id, false)}
                                  >
                                    忽略
                                  </Button>
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() => void handleFriendReq(matchedReq.id, true)}
                                  >
                                    同意
                                  </Button>
                                </div>
                              );
                            })()}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            );
          })()}

          {/* 个人与偏好设置 */}
          {drawer === "settings" && (
            <div className="flex-1 space-y-5 overflow-y-auto bg-[var(--e-bg)] p-4 text-[13px]">
              {/* 个人资料卡片 */}
              <div className="flex items-center justify-between rounded-[16px] bg-[var(--e-surface)] p-4 shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                <div className="flex min-w-0 items-center gap-3">
                  <MistoAvatar
                    src={user?.avatar}
                    fallback={(user?.nickname || profile.name).slice(0, 1) || "M"}
                    alt={user?.nickname || profile.name}
                    className="h-11 w-11 rounded-full text-[15px] shadow-sm"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[14.5px] font-semibold text-[var(--e-ink)]">
                      {user?.nickname || profile.name}
                    </div>
                    <div className="truncate text-[12px] text-[var(--e-muted)]">{profile.bio}</div>
                  </div>
                </div>
                <Button
                  variant="soft"
                  size="sm"
                  onClick={() => {
                    setProfileNameDraft(profile.name);
                    setProfileBioDraft(profile.bio);
                    setEditProfileOpen(true);
                  }}
                >
                  {t.drawer.editProfile}
                </Button>
              </div>

              {/* 全局个人收藏入口（跨社群干货收藏统一归档） */}
              <button
                type="button"
                onClick={() => setBookmarksOpen(true)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[16px] bg-[var(--e-surface)] p-4 text-left shadow-[0_4px_18px_rgba(20,22,31,0.04)] transition hover:bg-[var(--e-hover)]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--e-active)] text-[var(--e-accent)]">
                    <Bookmark className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[var(--e-ink)]">我的收藏</div>
                    <div className="truncate text-[11.5px] text-[var(--e-muted)]">
                      查看全站跨社群收藏的干货帖子
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--e-muted)]" />
              </button>

              {/* 安装到桌面（PWA 独立全屏应用模式） */}
              {!pwaStandalone && (
                <div className="flex items-center justify-between gap-3 rounded-[16px] border border-[var(--e-accent)]/20 bg-[var(--e-active)]/60 p-3.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--e-ink)]">
                      <Download className="h-3.5 w-3.5 text-[var(--e-accent)]" />
                      <span>安装「奇点俱乐部」到桌面</span>
                    </div>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--e-muted)]">
                      {pwaPrompt
                        ? "像原生 App 一样全屏打开，免地址栏遮挡"
                        : "iOS 请点 Safari 底部分享图标 →「添加到主屏幕」；Chrome/Edge 点地址栏右侧安装图标"}
                    </p>
                  </div>
                  {pwaPrompt && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={async () => {
                        try {
                          await pwaPrompt.prompt();
                          const choice = await pwaPrompt.userChoice;
                          if (choice.outcome === "accepted") {
                            setPwaPrompt(null);
                            setToast("正在安装到桌面…");
                          }
                        } catch {
                          setToast("请使用浏览器菜单添加到主屏幕");
                        }
                      }}
                    >
                      立即安装
                    </Button>
                  )}
                </div>
              )}

              {/* 外观与连接 */}
              <div className="space-y-1.5">
                <div className="px-2 text-[11.5px] font-medium text-[var(--e-muted)]">
                  {t.drawer.appearanceAndLang}
                </div>
                <div className="divide-y divide-[var(--e-border)] rounded-[16px] bg-[var(--e-surface)] px-4 shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                  <div className="flex items-center justify-between py-3">
                    <span>{t.drawer.themeMode}</span>
                    <Switch
                      checked={theme === "dark"}
                      onChange={(v) => setTheme(v ? "dark" : "light")}
                      label={t.drawer.themeMode}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 py-3">
                    <span>{t.drawer.language}</span>
                    <SegmentedControl<LocaleCode>
                      value={locale}
                      onChange={setLocale}
                      options={[
                        { value: "zh", label: "中文" },
                        { value: "en", label: "EN" },
                        { value: "ja", label: "日本語" },
                      ]}
                    />
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <span>{t.drawer.autoTranslate}</span>
                    <Switch
                      checked={autoTranslate}
                      onChange={setAutoTranslate}
                      label={t.drawer.autoTranslate}
                    />
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <span>{t.drawer.connectionStatus}</span>
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--e-ink2)]">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          user && availability === "online"
                            ? "bg-[var(--e-online)]"
                            : availability === "connecting"
                              ? "bg-[var(--e-amber)]"
                              : "bg-[var(--e-muted)]"
                        }`}
                      />
                      {!configured || !user
                        ? t.drawer.statusLoggedOut
                        : availability === "online"
                          ? `${t.drawer.statusConnected}${latencyMs ? ` · ${latencyMs}ms` : ""}`
                          : availability === "connecting"
                            ? t.drawer.statusConnecting
                            : t.drawer.statusDisconnected}
                    </span>
                  </div>
                </div>
              </div>

              {/* 通知与提示音 */}
              <div className="space-y-1.5">
                <div className="px-2 text-[11.5px] font-medium text-[var(--e-muted)]">
                  {t.drawer.notifSection}
                </div>
                <div className="divide-y divide-[var(--e-border)] rounded-[16px] bg-[var(--e-surface)] px-4 shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                  <div className="flex items-center justify-between py-3">
                    <span>{t.drawer.mentionPush}</span>
                    <Switch
                      checked={notif.mentionPush}
                      onChange={(v) => {
                        setNotif((p) => ({ ...p, mentionPush: v }));
                        if (client && activeCosmosKey) {
                          void client.cmty
                            .updateNotificationSettings({
                              communityId: activeCosmosKey,
                              mobilePush: v,
                            })
                            .catch(() => {});
                        }
                      }}
                      label={t.drawer.mentionPush}
                    />
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <span>{t.drawer.soundEnabled}</span>
                    <Switch
                      checked={notif.soundEnabled}
                      onChange={(v) => setNotif((p) => ({ ...p, soundEnabled: v }))}
                      label={t.drawer.soundEnabled}
                    />
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <span>{t.drawer.dndMode}</span>
                    <Switch
                      checked={notif.dnd}
                      onChange={(v) => {
                        setNotif((p) => ({ ...p, dnd: v }));
                        if (client && activeCosmosKey) {
                          void client.cmty
                            .updateNotificationSettings({
                              communityId: activeCosmosKey,
                              muteAll: v,
                            })
                            .catch(() => {});
                        }
                      }}
                      label={t.drawer.dndMode}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <SegmentedControl<MistoSoundId>
                      value={notif.soundId}
                      onChange={(v) => {
                        setNotif((p) => ({ ...p, soundId: v }));
                        playMistoSound(v, true);
                      }}
                      options={MISTO_SOUNDS.map((s) => ({
                        value: s.id,
                        label: t.drawer.soundLabel(s.id),
                      }))}
                    />
                    <Button variant="soft" size="sm" onClick={() => playMistoSound(notif.soundId, true)}>
                      <Volume2 className="h-3.5 w-3.5" />
                      {t.drawer.previewSound}
                    </Button>
                  </div>
                  {desktopNotifPerm !== "unsupported" && (
                    <div className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div>后台系统桌面弹窗</div>
                        <div className="mt-0.5 text-[11px] text-[var(--e-muted)]">
                          {desktopNotifPerm === "granted"
                            ? "已开启：切出页面时将弹出系统通知并支持点击直达"
                            : desktopNotifPerm === "denied"
                              ? "浏览器已拦截，请在地址栏权限设置中允许通知"
                              : "切出页面时在系统桌面弹窗提示新消息"}
                        </div>
                      </div>
                      {desktopNotifPerm === "granted" ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="rounded-full bg-[var(--e-success-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--e-success)]">
                            已开启
                          </span>
                          <Button
                            variant="soft"
                            size="sm"
                            onClick={() => {
                              const ok = showDesktopNotification({
                                title: "Misto · 桌面通知测试",
                                body: "如果你看到这条弹窗，说明系统桌面通知已正常工作",
                                tag: `misto_test_${Date.now()}`,
                                force: true,
                              });
                              setToast(
                                ok
                                  ? "已发送测试弹窗（若未看到，请检查系统通知设置或勿扰模式）"
                                  : "当前浏览器未允许桌面通知",
                              );
                            }}
                          >
                            测试弹窗
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="soft"
                          size="sm"
                          disabled={desktopNotifPerm === "denied"}
                          onClick={async () => {
                            const next = await requestDesktopNotificationPermission();
                            setDesktopNotifPerm(next);
                            if (next === "granted") {
                              showDesktopNotification({
                                title: "Misto 桌面通知已开启",
                                body: "切出页面或切换到其他窗口时，新消息将在这里提醒你",
                                tag: "misto_notif_enabled",
                                force: true,
                              });
                              setToast("已开启后台系统桌面通知");
                            } else if (next === "denied") {
                              setToast("浏览器已拒绝通知权限，请在地址栏设置中开启");
                            }
                          }}
                        >
                          {desktopNotifPerm === "denied" ? "已拦截" : "开启授权"}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 个人消息隐私（全局）：非好友私信的最终闸门 */}
              <div className="space-y-1.5">
                <div className="px-2 text-[11.5px] font-medium text-[var(--e-muted)]">
                  消息隐私
                </div>
                <div className="divide-y divide-[var(--e-border)] rounded-[16px] bg-[var(--e-surface)] px-4 shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                  <div className="py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div>谁可以给我发消息</div>
                        <div className="mt-0.5 text-[11px] text-[var(--e-muted)]">
                          选「所有人」后，同社群非好友才能向你发送消息请求；仅好友时对方会直接被拒绝
                        </div>
                      </div>
                      {!whoCanMessageLoaded && (
                        <span className="shrink-0 text-[11px] text-[var(--e-muted)]">读取中…</span>
                      )}
                    </div>
                    <div className="mt-2">
                      <SegmentedControl<"friends" | "everyone">
                        value={whoCanMessage}
                        onChange={async (next) => {
                          const prev = whoCanMessage;
                          setWhoCanMessage(next);
                          if (!client) return;
                          try {
                            await client.setting.update({ whoCanMessage: next });
                            setToast(
                              next === "everyone"
                                ? "已允许所有人给你发消息（同社群非好友会先进入消息请求）"
                                : "已改为仅好友可给你发消息",
                            );
                          } catch (err) {
                            setWhoCanMessage(prev);
                            setToast(
                              err instanceof Error
                                ? `更新消息隐私失败：${err.message}`
                                : "更新消息隐私失败",
                            );
                          }
                        }}
                        options={[
                          { value: "friends", label: "仅好友" },
                          { value: "everyone", label: "所有人" },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 当前社群个人隐私设置（允许同社群非好友私信 / 加好友） */}
              {activeCosmosKey && (
                <div className="space-y-1.5">
                  <div className="px-2 text-[11.5px] font-medium text-[var(--e-muted)]">
                    当前社群隐私
                  </div>
                  <div className="divide-y divide-[var(--e-border)] rounded-[16px] bg-[var(--e-surface)] px-4 shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                    <div className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div>允许同社群非好友私信</div>
                        <div className="mt-0.5 text-[11px] text-[var(--e-muted)]">
                          关闭后，仅好友可直接向你发起私聊
                        </div>
                      </div>
                      <Switch
                        checked={cmtyPrivacy.allowPrivateChat}
                        onChange={async (v) => {
                          const prevVal = cmtyPrivacy.allowPrivateChat;
                          setCmtyPrivacy((p) => ({ ...p, allowPrivateChat: v }));
                          if (!client) return;
                          try {
                            await client.cmty.updatePrivacySettings({
                              communityId: activeCosmosKey,
                              allowPrivateChat: v,
                            });
                            setToast(v ? "已允许同社群非好友私信" : "已关闭同社群非好友私信");
                          } catch (err) {
                            setCmtyPrivacy((p) => ({ ...p, allowPrivateChat: prevVal }));
                            setToast(
                              err instanceof Error ? `更新隐私设置失败：${err.message}` : "更新隐私设置失败",
                            );
                          }
                        }}
                        label="允许同社群非好友私信"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div>允许同社群成员加我好友</div>
                        <div className="mt-0.5 text-[11px] text-[var(--e-muted)]">
                          关闭后，同社群成员将无法直接向你发送好友申请
                        </div>
                      </div>
                      <Switch
                        checked={cmtyPrivacy.allowAddFriend}
                        onChange={async (v) => {
                          const prevVal = cmtyPrivacy.allowAddFriend;
                          setCmtyPrivacy((p) => ({ ...p, allowAddFriend: v }));
                          if (!client) return;
                          try {
                            await client.cmty.updatePrivacySettings({
                              communityId: activeCosmosKey,
                              allowAddFriend: v,
                            });
                            setToast(v ? "已允许同社群成员添加好友" : "已关闭同社群成员添加好友");
                          } catch (err) {
                            setCmtyPrivacy((p) => ({ ...p, allowAddFriend: prevVal }));
                            setToast(
                              err instanceof Error ? `更新隐私设置失败：${err.message}` : "更新隐私设置失败",
                            );
                          }
                        }}
                        label="允许同社群成员加我好友"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div>在本社群展示我的在线状态</div>
                        <div className="mt-0.5 text-[11px] text-[var(--e-muted)]">
                          关闭后，你在本社群成员列表中将以离线状态展示
                        </div>
                      </div>
                      <Switch
                        checked={cmtyPrivacy.showOnlineStatus}
                        onChange={async (v) => {
                          const prevVal = cmtyPrivacy.showOnlineStatus;
                          setCmtyPrivacy((p) => ({ ...p, showOnlineStatus: v }));
                          if (!client) return;
                          try {
                            await client.cmty.updatePrivacySettings({
                              communityId: activeCosmosKey,
                              showOnlineStatus: v,
                            });
                            setToast(v ? "已在本社群公开在线状态" : "已在本社群隐藏在线状态");
                            void syncCommunityMembersAndOnline(client, activeCosmosKey)
                              .then((snap) => {
                                if (typeof snap.onlineCount === "number") {
                                  setCosmosList((prev) =>
                                    prev.map((c) =>
                                      c.key === activeCosmosKey ? { ...c, online: snap.onlineCount! } : c,
                                    ),
                                  );
                                }
                                if (snap.members) {
                                  setMembers(snap.members);
                                }
                              })
                              .catch(() => {});
                          } catch (err) {
                            setCmtyPrivacy((p) => ({ ...p, showOnlineStatus: prevVal }));
                            setToast(
                              err instanceof Error ? `更新隐私设置失败：${err.message}` : "更新隐私设置失败",
                            );
                          }
                        }}
                        label="在本社群展示我的在线状态"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 安全与账号 */}
              <div className="space-y-1.5">
                <div className="px-2 text-[11.5px] font-medium text-[var(--e-muted)]">
                  {t.drawer.accountSecurity}
                </div>
                <div className="divide-y divide-[var(--e-border)] overflow-hidden rounded-[16px] bg-[var(--e-surface)] shadow-[0_4px_18px_rgba(20,22,31,0.04)]">
                  {client && (
                    <button
                      type="button"
                      onClick={() => setDevicesOpen(true)}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[var(--e-hover)]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <MonitorSmartphone className="h-4 w-4 text-[var(--e-accent)]" />
                        {t.drawer.devices}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-[var(--e-muted)]">
                        {deviceSnapshot
                          ? t.drawer.devicesSummary(
                              deviceSnapshot.onlineCount,
                              deviceSnapshot.total,
                            )
                          : t.drawer.devicesHint}
                        <ChevronRight className="h-4 w-4" />
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setBlacklistOpen(true)}
                    className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition hover:bg-[var(--e-hover)]"
                  >
                    <span>{t.drawer.blacklist}</span>
                    <span className="inline-flex items-center gap-1 text-[12px] text-[var(--e-muted)]">
                      {t.drawer.peopleCount(blockedUsers.length)}
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenReport({
                        label: t.drawer.report,
                        kind: "app",
                      })
                    }
                    className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition hover:bg-[var(--e-hover)]"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-[var(--e-amber)]" />
                      {t.drawer.report}
                    </span>
                    <ChevronRight className="h-4 w-4 text-[var(--e-muted)]" />
                  </button>
                  {client && (
                    <button
                      type="button"
                      onClick={() => setMyComplaintsOpen(true)}
                      className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition hover:bg-[var(--e-hover)]"
                    >
                      <span>我的举报记录</span>
                      <ChevronRight className="h-4 w-4 text-[var(--e-muted)]" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLegalOpen(true)}
                    className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition hover:bg-[var(--e-hover)]"
                  >
                    <span>{t.drawer.legal}</span>
                    <ChevronRight className="h-4 w-4 text-[var(--e-muted)]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteAccountOpen(true)}
                    className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-[var(--e-danger)] transition hover:bg-[var(--e-hover)]"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Trash2 className="h-4 w-4" />
                      {t.drawer.deactivate}
                    </span>
                    <ChevronRight className="h-4 w-4 opacity-60" />
                  </button>
                </div>
              </div>

              {user && (
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    setDrawer(null);
                    setToast("已退出当前账号");
                    router.replace("/login");
                  }}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] bg-[var(--e-surface)] py-3 text-[13px] font-medium text-[var(--e-danger)] shadow-[0_4px_18px_rgba(20,22,31,0.04)] transition hover:bg-[var(--e-danger-soft)]"
                >
                  <LogOut className="h-4 w-4" />
                  {t.drawer.logout}
                </button>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* 添加好友 */}
      <Dialog
        open={addFriendOpen}
        onClose={() => setAddFriendOpen(false)}
        title="添加好友"
        subtitle="输入对方的 Misto ID 或手机号发起 1 对 1 好友申请"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddFriendOpen(false)}>
              取消
            </Button>
            <Button variant="primary" onClick={submitAddFriend}>
              发送申请
            </Button>
          </>
        }
      >
        <input
          value={friendInput}
          onChange={(e) => setFriendInput(e.target.value)}
          placeholder="例如：misto_suqing"
          className="h-9 w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3 text-[13px] text-[var(--e-ink)] outline-none focus:border-[var(--e-accent)]"
        />
      </Dialog>

      {/* 编辑个人资料 */}
      <Dialog
        open={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
        title="编辑个人资料"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditProfileOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                const trimmed = profileNameDraft.trim();
                if (trimmed) {
                  if (client) {
                    try {
                      await bridgeUpdateNickname(client, trimmed, profileBioDraft.trim());
                    } catch (err) {
                      setToast(err instanceof Error ? `资料保存失败：${err.message}` : "资料保存失败");
                      return;
                    }
                  }
                  setProfile({ name: trimmed, bio: profileBioDraft.trim() });
                  setToast("个人资料已更新");
                }
                setEditProfileOpen(false);
              }}
            >
              <Check className="h-3.5 w-3.5" />
              保存
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--e-muted)]">昵称</span>
            <input
              value={profileNameDraft}
              onChange={(e) => setProfileNameDraft(e.target.value)}
              className="h-9 w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3 text-[13px] text-[var(--e-ink)] outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--e-muted)]">个性签名 / Misto ID</span>
            <input
              value={profileBioDraft}
              onChange={(e) => setProfileBioDraft(e.target.value)}
              className="h-9 w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3 text-[13px] text-[var(--e-ink)] outline-none"
            />
          </label>
        </div>
      </Dialog>

      {/* 登录设备管理（多端登录状态 / 移除其他设备） */}
      <DeviceSessionsDialog
        open={devicesOpen}
        onClose={() => setDevicesOpen(false)}
        client={client}
        onSnapshot={setDeviceSnapshot}
      />

      {/* 黑名单管理 */}
      <Dialog
        open={blacklistOpen}
        onClose={() => setBlacklistOpen(false)}
        title="黑名单与屏蔽管理"
        subtitle="被屏蔽用户的私聊与动态将不会出现在你的视野中"
        size="sm"
        footer={
          <Button variant="primary" onClick={() => setBlacklistOpen(false)}>
            完成
          </Button>
        }
      >
        {blockedUsers.length === 0 ? (
          <p className="py-4 text-center text-[12.5px] text-[var(--e-muted)]">当前没有已屏蔽的用户。</p>
        ) : (
          <div className="space-y-2">
            {blockedUsers.map((item) => (
              <div
                key={item.userId}
                className="flex items-center justify-between rounded-[9px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3 py-2"
              >
                <span className="text-[13px] text-[var(--e-ink)]">{item.name}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    if (client) {
                      try {
                        await client.contact.unblockContact(item.userId);
                        // 解除拉黑后主动校准一次对方在线态
                        void client.online
                          .checkOnlineStatus(item.userId)
                          .then((res) => {
                            if (!res) return;
                            const nextOnline = Boolean(res.isOnline);
                            setPeers((prev) =>
                              prev.map((p) =>
                                p.id === item.userId ? { ...p, online: nextOnline } : p,
                              ),
                            );
                          })
                          .catch(() => {});
                      } catch (err) {
                        setToast(err instanceof Error ? `解除屏蔽失败：${err.message}` : "解除屏蔽失败");
                        return;
                      }
                    }
                    setBlockedUsers((prev) => prev.filter((b) => b.userId !== item.userId));
                    setToast(`已解除屏蔽「${item.name}」`);
                  }}
                >
                  解除屏蔽
                </Button>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      {/* 协议与隐私 */}
      <Dialog
        open={legalOpen}
        onClose={() => setLegalOpen(false)}
        title="用户协议与隐私政策"
        subtitle="Misto · 奇点俱乐部合规声明"
        size="md"
        footer={
          <Button variant="primary" onClick={() => setLegalOpen(false)}>
            我已了解
          </Button>
        }
      >
        <div className="space-y-2.5 text-[12.5px] leading-relaxed text-[var(--e-ink2)]">
          <p>1. 奇点俱乐部仅在提供即时通讯与社区互动所必需的最小范围内收集账号与设备信息。</p>
          <p>2. 平台严格禁止涉诈引流、色情低俗、人身攻击及违法违规内容，支持一键举报与拉黑，并在 24 小时内核实处置。</p>
          <p>3. 你可随时在设置中导出数据、管理黑名单或申请永久注销账号。</p>
        </div>
      </Dialog>

      {/* 注销账号确认 */}
      <Dialog
        open={deleteAccountOpen}
        onClose={() => setDeleteAccountOpen(false)}
        title="申请注销账号"
        subtitle="注销后 15 天冷静期内可撤销，期满后数据将永久清除"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteAccountOpen(false)}>
              暂不注销
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (client) {
                  try {
                    await bridgeDeactivateAccount(client);
                    await logout();
                  } catch (err) {
                    setToast(err instanceof Error ? `注销申请失败：${err.message}` : "注销申请失败");
                    return;
                  }
                }
                setDeleteAccountOpen(false);
                setDrawer(null);
                setToast("已提交注销申请（15 天冷静期内可随时撤销）");
                router.replace("/login");
              }}
            >
              确认申请注销
            </Button>
          </>
        }
      >
        <p className="text-[12.5px] leading-relaxed text-[var(--e-ink2)]">
          注销账号将解绑手机号、清空个人好友关系并退出所有已加入社群，请确认你已备份重要干货内容。
        </p>
      </Dialog>

      {/* 修改好友备注弹窗（替代原生 window.prompt） */}
      <Dialog
        open={Boolean(remarkTarget)}
        onClose={() => setRemarkTarget(null)}
        title={t.drawer.editRemarkTitle}
        subtitle={remarkTarget ? `${remarkTarget.name} (${remarkTarget.id})` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemarkTarget(null)}>
              {t.drawer.cancel}
            </Button>
            <Button
              variant="primary"
              disabled={remarkSaving}
              onClick={async () => {
                if (!remarkTarget) return;
                const trimmed = remarkDraft.trim();
                setRemarkSaving(true);
                try {
                  if (client) {
                    await client.contact.updateRemark(remarkTarget.id, trimmed);
                  }
                  setPeers((prev) =>
                    prev.map((item) =>
                      item.id === remarkTarget.id ? { ...item, name: trimmed || item.id } : item,
                    ),
                  );
                  setRemarkTarget(null);
                  setToast("好友备注已更新");
                } catch (err) {
                  setToast(err instanceof Error ? `改备注失败：${err.message}` : "改备注失败");
                } finally {
                  setRemarkSaving(false);
                }
              }}
            >
              {t.drawer.save}
            </Button>
          </>
        }
      >
        <input
          value={remarkDraft}
          onChange={(e) => setRemarkDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter" && remarkTarget && !remarkSaving) {
              e.preventDefault();
              void (async () => {
                const trimmed = remarkDraft.trim();
                setRemarkSaving(true);
                try {
                  if (client) {
                    await client.contact.updateRemark(remarkTarget.id, trimmed);
                  }
                  setPeers((prev) =>
                    prev.map((item) =>
                      item.id === remarkTarget.id ? { ...item, name: trimmed || item.id } : item,
                    ),
                  );
                  setRemarkTarget(null);
                  setToast("好友备注已更新");
                } catch (err) {
                  setToast(err instanceof Error ? `改备注失败：${err.message}` : "改备注失败");
                } finally {
                  setRemarkSaving(false);
                }
              })();
            }
          }}
          autoFocus
          placeholder={t.drawer.editRemarkPlaceholder}
          className="h-10 w-full rounded-[10px] border border-[var(--e-border-strong)] bg-[var(--e-surface-soft)] px-3 text-[13px] text-[var(--e-ink)] outline-none focus:border-[var(--e-accent)]"
        />
      </Dialog>

      {/* 删除好友确认弹窗（替代原生 window.confirm） */}
      <Dialog
        open={Boolean(deleteFriendTarget)}
        onClose={() => setDeleteFriendTarget(null)}
        title={t.drawer.deleteFriendTitle}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteFriendTarget(null)}>
              {t.drawer.cancel}
            </Button>
            <Button
              variant="danger"
              disabled={deletingFriend}
              onClick={async () => {
                if (!deleteFriendTarget) return;
                setDeletingFriend(true);
                try {
                  if (client) {
                    await client.contact.removeContact(deleteFriendTarget.id);
                  }
                  setPeers((prev) => prev.filter((item) => item.id !== deleteFriendTarget.id));
                  if (activePeerId === deleteFriendTarget.id) setActivePeerId(null);
                  setToast(`已删除好友 ${deleteFriendTarget.name}`);
                  setDeleteFriendTarget(null);
                } catch (err) {
                  setToast(err instanceof Error ? `删除失败：${err.message}` : "删除好友失败");
                } finally {
                  setDeletingFriend(false);
                }
              }}
            >
              {t.drawer.confirmDelete}
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[var(--e-ink2)]">
          {deleteFriendTarget ? t.drawer.deleteFriendConfirm(deleteFriendTarget.name) : ""}
        </p>
      </Dialog>

      <Dialog
        open={myComplaintsOpen}
        onClose={() => setMyComplaintsOpen(false)}
        title="我的举报记录"
        subtitle="查看你提交的安全举报与平台处理反馈"
        size="md"
      >
        <div className="max-h-80 space-y-2.5 overflow-y-auto text-xs">
          {myComplaintsLoading ? (
            <div className="py-8 text-center text-[var(--e-muted)]">正在加载举报记录…</div>
          ) : myComplaints.length === 0 ? (
            <div className="py-8 text-center text-[var(--e-muted)]">暂无举报记录</div>
          ) : (
            myComplaints.map((item) => {
              const targetLabel =
                ["用户", "群组", "社群", "应用"][item.targetType] ?? "对象";
              const typeLabel =
                ["骚扰攻击", "涉嫌诈骗", "垃圾广告", "色情低俗", "违法违规", "其他违规"][
                  item.type
                ] ?? "其他违规";
              const statusMeta =
                item.status === 2
                  ? { text: "已处理", cls: "bg-[var(--e-green-soft)] text-[var(--e-green)]" }
                  : item.status === 3
                    ? { text: "已驳回", cls: "bg-[var(--e-danger-soft)] text-[var(--e-danger)]" }
                    : item.status === 1
                      ? { text: "处理中", cls: "bg-[var(--e-active)] text-[var(--e-accent)]" }
                      : { text: "待处理", cls: "bg-[var(--e-subtle)] text-[var(--e-muted)]" };
              const createdStr = item.createdAt
                ? new Date(
                    item.createdAt < 1e12 ? item.createdAt * 1000 : item.createdAt,
                  ).toLocaleString()
                : "";
              return (
                <div
                  key={item.complaintId}
                  className="space-y-1.5 rounded-xl border border-[var(--e-border)] bg-[var(--e-subtle)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold text-[var(--e-ink)]">
                      <span>{typeLabel}</span>
                      <span className="text-[11px] font-normal text-[var(--e-muted)]">
                        · {targetLabel}
                      </span>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${statusMeta.cls}`}
                    >
                      {statusMeta.text}
                    </span>
                  </div>
                  {item.description && (
                    <p className="leading-relaxed text-[var(--e-ink2)]">{item.description}</p>
                  )}
                  {item.feedback && (
                    <div className="rounded-lg bg-[var(--e-surface)] px-2.5 py-1.5 text-[11.5px] text-[var(--e-ink2)]">
                      <span className="font-medium text-[var(--e-ink)]">处理反馈：</span>
                      {item.feedback}
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[10.5px] text-[var(--e-muted)]">
                    <span>工单号：{item.complaintId}</span>
                    {createdStr && <span>{createdStr}</span>}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Dialog>

      <GlobalBookmarksDialog
        open={bookmarksOpen}
        onClose={() => setBookmarksOpen(false)}
      />
    </>,
    document.body,
  );
}
