"use client";
/** Misto · 奇点纯顶部极简主壳体，串联全部宇宙工作区与右侧抽屉。 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  Bell,
  Compass,
  FileText,
  Hash,
  MessageSquare,
  Radio,
  Settings2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  activeSpaceTabAtom,
  aiPanelRequestAtom,
  drawerAtom,
  hubOpenAtom,
  type SpaceTab,
} from "@/shared/state/appAtoms";
import { useMistoT } from "@/shared/i18n/messages";
import { featureFlags } from "@/shared/config/features";
import { BACK_PRIORITY, useBackGuard, useBackLayer } from "@/shared/lib/backNavigation";
import { AmbientBackdrop } from "@/shared/ui/AmbientBackdrop";
import { Button } from "@/shared/ui/Button";
import { MistoLogo } from "@/shared/ui/MistoLogo";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { bridgeSubmitReport } from "@/adapters/sdk/mistoBridge";
import { useMistoSdkSync } from "@/adapters/sdk/mistoSdkSync";
import { hasPermission } from "@/features/cosmos/permissions";
import { pickInitialChannelId } from "@/features/cosmos/channelSelection";
import {
  activeChannelIdAtom,
  activeCosmosKeyAtom,
  blockedUsersAtom,
  channelsAtom,
  coldStartModeAtom,
  cosmosInitialAttemptUserAtom,
  cosmosListAtom,
  dmPeersAtom,
  friendRequestsAtom,
  joinRequestsAtom,
  pendingDeepLinkCosmosAtom,
  personaAtom,
  profileInfoAtom,
  rolesAtom,
  systemNotifUnreadAtom,
  toastAtom,
} from "@/features/cosmos/model/mistoStore";
import { CosmosSwitcher } from "@/features/cosmos/components/CosmosSwitcher";
import { CosmosInviteDialog } from "@/features/cosmos/components/CosmosInviteDialog";
import { CosmosHubView } from "@/features/cosmos/components/CosmosHubView";
import { CosmosBriefView } from "@/features/cosmos/components/CosmosBriefView";
import { ChannelWorkspace } from "@/features/cosmos/components/ChannelWorkspace";
import { CosmosManageModal, type ManageTab } from "@/features/cosmos/components/CosmosManageModal";
import { ForumWorkspace } from "@/features/forum/components/ForumWorkspace";
import { VoiceRoomView } from "@/features/voice/components/VoiceRoomView";
import { FloatingVoiceDock } from "@/features/voice/components/FloatingVoiceDock";
import { ActiveCallOverlay } from "@/features/voice/components/ActiveCallOverlay";
import { VoiceRoomProvider, useVoiceRoom } from "@/features/voice/model/VoiceRoomProvider";
import { ColdStartSpace } from "@/features/ai/components/ColdStartSpace";
import { FloatingAiOrb } from "@/features/ai/components/FloatingAiOrb";
import {
  ReportDialog,
  type ReportSubmitPayload,
  type ReportTarget,
} from "@/features/safety/ReportDialog";
import { SettingsDrawer } from "./SettingsDrawer";
import { IncomingMessageBanner } from "./IncomingMessageBanner";
import { MistoShellSkeleton } from "./MistoShellSkeleton";

export function MistoShell() {
  return (
    <VoiceRoomProvider>
      <MistoShellInner />
    </VoiceRoomProvider>
  );
}

function MistoShellInner() {
  useMistoSdkSync();
  const router = useRouter();
  const { client, user, restoring } = useMistoSdk();
  const { joinedRoom } = useVoiceRoom();
  const [spaceTab, setSpaceTab] = useAtom(activeSpaceTabAtom);
  const t = useMistoT();
  const [drawer, setDrawer] = useAtom(drawerAtom);
  const setAiPanelRequest = useSetAtom(aiPanelRequestAtom);

  const persona = useAtomValue(personaAtom);
  const roles = useAtomValue(rolesAtom);
  const channels = useAtomValue(channelsAtom);
  const cosmosList = useAtomValue(cosmosListAtom);
  const cosmosInitialAttemptUser = useAtomValue(cosmosInitialAttemptUserAtom);
  const setPendingDeepLinkCosmos = useSetAtom(pendingDeepLinkCosmosAtom);
  const [coldStart, setColdStart] = useAtom(coldStartModeAtom);
  const [activeCosmosKey, setActiveCosmosKey] = useAtom(activeCosmosKeyAtom);
  const [activeChannelId, setActiveChannelId] = useAtom(activeChannelIdAtom);
  const peers = useAtomValue(dmPeersAtom);
  const friendRequests = useAtomValue(friendRequestsAtom);
  const joinRequests = useAtomValue(joinRequestsAtom);
  const systemNotifUnread = useAtomValue(systemNotifUnreadAtom);
  const profile = useAtomValue(profileInfoAtom);
  const setBlockedUsers = useSetAtom(blockedUsersAtom);
  const [toast, setToast] = useAtom(toastAtom);

  const [hubOpen, setHubOpen] = useAtom(hubOpenAtom);
  const [hubOpenedFromCosmos, setHubOpenedFromCosmos] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [manageTab, setManageTab] = useState<ManageTab>("general");
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);

  const openDiscoverRef = useRef<() => void>(() => {});
  const openCreateRef = useRef<() => void>(() => {});
  const shellRootRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);

  // 切换大厅 / 社群 / 顶部页签时，强制归零外层壳体、主工作区与 window 滚动偏移，防止顶栏被任何子元素滚动顶出视口
  useEffect(() => {
    if (shellRootRef.current) shellRootRef.current.scrollTop = 0;
    if (mainRef.current) mainRef.current.scrollTop = 0;
    if (typeof window !== "undefined") window.scrollTo(0, 0);
  }, [hubOpen, coldStart, activeCosmosKey, spaceTab]);
  const deepLinkCosmosRef = useRef<string>("");

  // 支持从邀请页跳回时通过 ?cosmos=<id> 直达目标社群
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const targetCosmos = params.get("cosmos")?.trim() || "";
    if (targetCosmos) {
      deepLinkCosmosRef.current = targetCosmos;
      setPendingDeepLinkCosmos(targetCosmos);
      setActiveCosmosKey(targetCosmos);
      setColdStart(false);
      setHubOpen(false);
      setHubOpenedFromCosmos(false);
      // 与「社群大厅进入」「切换器进入」保持一致：直达社群时重置页签与当前频道，
      // 否则从语音房/论坛页跳到邀请页再回来，会带着旧页签落进新社群的语音房。
      setSpaceTab("channel");
      setActiveChannelId("");
      params.delete("cosmos");
      const nextUrl = params.toString()
        ? `${window.location.pathname}?${params.toString()}`
        : window.location.pathname;
      window.history.replaceState({}, "", nextUrl);
    }
  }, [
    setActiveChannelId,
    setActiveCosmosKey,
    setColdStart,
    setHubOpen,
    setPendingDeepLinkCosmos,
    setSpaceTab,
  ]);

  useEffect(() => {
    const pending = deepLinkCosmosRef.current;
    if (!pending || cosmosList.length === 0) return;
    if (cosmosList.some((c) => c.key === pending)) {
      setActiveCosmosKey(pending);
      setColdStart(false);
      setHubOpen(false);
      setHubOpenedFromCosmos(false);
      deepLinkCosmosRef.current = "";
    }
  }, [cosmosList, setActiveCosmosKey, setColdStart, setHubOpen]);

  useEffect(() => {
    if (!hubOpen) {
      setHubOpenedFromCosmos(false);
    }
  }, [hubOpen]);

  useEffect(() => {
    if (!restoring && !user) {
      router.replace("/login");
    }
  }, [restoring, user, router]);

  useEffect(() => {
    if (!toast) return;
    const isError = /失败|错误|不可用|超时/.test(toast);
    const timer = window.setTimeout(() => setToast(""), isError ? 4200 : 2400);
    return () => window.clearTimeout(timer);
  }, [toast, setToast]);

  // 浏览器返回手势：首页二次确认退出；抽屉/社群大厅按层级关闭，弹窗由共享 Dialog 统一注册
  useBackGuard(
    () => setToast("已到首页，再按一次返回即可退出"),
    !restoring && Boolean(user),
  );
  useBackLayer(drawer !== null, () => setDrawer(null), BACK_PRIORITY.drawer);
  useBackLayer(
    hubOpen && hubOpenedFromCosmos && Boolean(activeCosmosKey),
    () => setHubOpen(false),
    BACK_PRIORITY.hub,
  );

  const currentCosmos =
    cosmosList.find((c) => c.key === activeCosmosKey) ?? cosmosList.find((c) => c.joined) ?? null;

  const isCurrentOwner =
    persona === "owner" ||
    Boolean(currentCosmos?.ownerId && user?.userId && currentCosmos.ownerId === user.userId);

  const canManageAny =
    isCurrentOwner ||
    hasPermission(persona, "manage_channels", roles) ||
    hasPermission(persona, "manage_posts", roles) ||
    hasPermission(persona, "manage_roles", roles) ||
    hasPermission(persona, "approve_join", roles);

  const canApproveJoin = hasPermission(persona, "approve_join", roles);
  const totalUnreadDm = peers.reduce((sum, p) => sum + p.unread, 0);
  const totalChannelUnread = channels.reduce((sum, ch) => sum + (ch.unread ?? 0), 0);
  const totalBellCount =
    systemNotifUnread +
    friendRequests.length +
    (canApproveJoin ? joinRequests.length : 0);

  const tabs: readonly { key: SpaceTab; label: string }[] = [
    { key: "brief", label: t.nav.brief },
    { key: "channel", label: t.nav.channel },
    { key: "forum", label: t.nav.forum },
    ...(featureFlags.enablePublicVoice ? [{ key: "voice" as const, label: t.nav.voice }] : []),
  ];

  function openManage(tab: ManageTab = "general") {
    setManageTab(tab);
    setManageOpen(true);
  }

  function returnToVoiceRoom(cosmosKey: string, channelId: string) {
    if (cosmosKey) setActiveCosmosKey(cosmosKey);
    if (channelId) setActiveChannelId(channelId);
    setColdStart(false);
    setHubOpen(false);
    setSpaceTab("voice");
  }

  const isViewingJoinedVoiceRoom = Boolean(
    joinedRoom &&
      !hubOpen &&
      !coldStart &&
      spaceTab === "voice" &&
      activeCosmosKey === joinedRoom.cosmosKey &&
      (activeChannelId === joinedRoom.channelId ||
        // 当前激活的是文字频道时，VoiceRoomView 会回落到“已加入的语音房”或第一个语音频道；
        // 只有该语音频道确实存在于频道列表里，才认为主内容正在展示这个房间。
        (!channels.some((c) => c.channelType === "voice" && c.id === activeChannelId) &&
          channels.some((c) => c.channelType === "voice" && c.id === joinedRoom.channelId))),
  );

  async function handleReportSubmit(payload: ReportSubmitPayload): Promise<boolean> {
    if (!reportTarget) return false;
    try {
      const res = await bridgeSubmitReport(
        client,
        {
          kind: reportTarget.kind,
          label: reportTarget.label,
          targetId: reportTarget.targetId,
          reason: payload.reason,
          note: payload.note,
          evidenceImages: payload.evidenceImages,
          messageIds: reportTarget.messageIds,
        },
        { signal: payload.signal },
      );
      if (payload.alsoBlock && reportTarget.blockUserId && reportTarget.blockUserId !== user?.userId) {
        const blockId = reportTarget.blockUserId;
        const blockName = reportTarget.blockUserName || blockId;
        if (client) {
          await client.contact.blockContact(blockId).catch(() => {});
        }
        setBlockedUsers((prev) =>
          prev.some((b) => b.userId === blockId) ? prev : [...prev, { userId: blockId, name: blockName }],
        );
      }
      const ticket = res.complaintId ? "，工单已受理" : "";
      setToast(
        `已提交举报（${payload.reason}${ticket}）${payload.alsoBlock ? "，并已屏蔽对方" : ""}`,
      );
      return true;
    } catch (err) {
      setToast(err instanceof Error ? `举报提交失败：${err.message}` : "举报提交失败");
      return false;
    }
  }

  // 刷新恢复登录态或首次同步社群列表时展示完整壳体骨架图，消除闪烁与白屏
  if (
    restoring ||
    (Boolean(user) && cosmosInitialAttemptUser !== user?.userId && cosmosList.length === 0)
  ) {
    return <MistoShellSkeleton />;
  }

  const isFixedChannelLayout = !hubOpen && !coldStart && spaceTab === "channel";

  return (
    <div
      ref={shellRootRef}
      className="relative flex h-dvh flex-col overflow-clip bg-[var(--e-bg)] text-[var(--e-ink)]"
    >
      {/* 晨雾星轨全域环境背景层（独立裁剪，不撑大主壳体 scrollHeight） */}
      <AmbientBackdrop mode="contained" />

      {/* 纯顶部极简导航（桌面端居中三栏，移动端精简顶栏 + 底部导航栏） */}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--e-border)] bg-[var(--e-header-glass)] px-3 shadow-[0_1px_2px_rgba(16,22,48,0.03)] backdrop-blur-2xl sm:px-5 md:grid md:h-16 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-3 md:px-6">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              if (coldStart) return;
              if (hubOpen) {
                if (!activeCosmosKey) return;
                setHubOpen(false);
              } else {
                setHubOpenedFromCosmos(true);
                setHubOpen(true);
              }
            }}
            title={t.nav.cosmosListTitle}
            className="flex shrink-0 cursor-pointer items-center gap-2 rounded-[10px] px-1 py-1 transition hover:bg-[var(--e-hover)] sm:px-1.5"
          >
            <MistoLogo className="h-7 w-7 shrink-0" />
            <span className="hidden shrink-0 text-[15px] font-semibold tracking-tight sm:inline">
              {t.brand}
            </span>
          </button>
          {!coldStart && !hubOpen && (
            <span className="hidden opacity-20 sm:inline shrink-0">/</span>
          )}
          <CosmosSwitcher
            hideTrigger={hubOpen || coldStart}
            onOpenDiscoverRef={openDiscoverRef}
            onOpenCreateRef={openCreateRef}
            onEnterCosmos={(key) => {
              if (key !== activeCosmosKey) setActiveChannelId("");
              setActiveCosmosKey(key);
              setColdStart(false);
              setHubOpen(false);
              setSpaceTab("brief");
            }}
          />
          {!coldStart && !hubOpen && currentCosmos?.joined && (
            <Button
              variant="glass"
              size="sm"
              onClick={() => setInviteOpen(true)}
              aria-label={t.nav.invite}
              className="shrink-0 px-2 sm:px-2.5"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{t.nav.invite}</span>
            </Button>
          )}
          {!coldStart && !hubOpen && currentCosmos?.joined && canManageAny && (
            <Button
              variant="glass"
              size="sm"
              onClick={() => openManage("general")}
              aria-label={t.nav.manage}
              className="shrink-0 px-2 sm:px-2.5"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{t.nav.manage}</span>
            </Button>
          )}
        </div>

        {!coldStart && !hubOpen ? (
          <nav className="hidden md:flex items-center justify-self-center gap-1 rounded-full bg-[var(--e-subtle)] p-1">
            {tabs.map((t) => {
              const active = spaceTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => {
                    setHubOpen(false);
                    if (
                      t.key === "channel" &&
                      channels.some((c) => c.id === activeChannelId && c.channelType === "voice")
                    ) {
                      setActiveChannelId(pickInitialChannelId(channels));
                    }
                    setSpaceTab(t.key);
                  }}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs transition sm:px-3.5 ${
                    active
                      ? "bg-[var(--e-surface)] font-semibold text-[var(--e-ink)] shadow-[0_1px_4px_rgba(0,0,0,0.06)]"
                      : "text-[var(--e-muted)] hover:text-[var(--e-ink)]"
                  }`}
                >
                  <span>{t.label}</span>
                  {t.key === "channel" && totalChannelUnread > 0 && !active && (
                    <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--e-danger)] px-1 text-[10px] font-semibold tabular-nums text-white">
                      {totalChannelUnread > 99 ? "99+" : totalChannelUnread}
                    </span>
                  )}
                  {t.key === "voice" && joinedRoom && (
                    <span
                      className="relative flex h-2 w-2"
                      title={`正在语音房：${joinedRoom.channelName}`}
                    >
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--e-online)] opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--e-online)]" />
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        ) : (
          <div className="hidden md:block" />
        )}

        <div className="flex shrink-0 items-center justify-self-end gap-0.5 sm:gap-1">
          <button
            type="button"
            onClick={() => setDrawer("messages")}
            aria-label={t.nav.dmAria}
            className="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--e-ink2)] hover:bg-[var(--e-hover)] sm:h-9 sm:w-9"
          >
            <MessageSquare size={17} strokeWidth={1.9} />
            {totalUnreadDm > 0 && (
              <span className="absolute top-0.5 right-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--e-accent)] px-1 text-[10px] font-semibold text-white sm:top-1 sm:right-1">
                {totalUnreadDm}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setDrawer("contacts")}
            aria-label={t.nav.contactsAria}
            className="hidden sm:inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[var(--e-ink2)] hover:bg-[var(--e-hover)]"
          >
            <Users size={17} strokeWidth={1.9} />
          </button>

          <button
            type="button"
            onClick={() => setDrawer("notifications")}
            aria-label={t.nav.notificationsAria}
            className="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--e-ink2)] hover:bg-[var(--e-hover)] sm:h-9 sm:w-9"
          >
            <Bell size={17} strokeWidth={1.9} />
            {totalBellCount > 0 && (
              <span className="absolute top-0.5 right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--e-danger)] px-1 text-[9.5px] font-semibold tabular-nums text-white">
                {totalBellCount > 99 ? "99+" : totalBellCount}
              </span>
            )}
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => setDrawer("settings")}
              className="ml-0.5 flex h-8 cursor-pointer items-center gap-2 rounded-full bg-[var(--e-subtle)] p-0.5 hover:bg-[var(--e-hover)] sm:ml-1 sm:h-9 sm:pr-2.5 sm:pl-1"
            >
              <MistoAvatar
                src={user.avatar}
                fallback={Array.from(user.nickname.trim())[0] || "M"}
                alt={user.nickname}
                className="h-7 w-7 rounded-full text-xs"
              />
              <span className="hidden max-w-[96px] truncate text-xs font-medium sm:inline">
                {user.nickname}
              </span>
            </button>
          ) : (
            <div className="ml-1 flex items-center gap-1.5">
              <Link
                href="/login"
                className="inline-flex h-8 items-center rounded-[9px] bg-[var(--e-accent)] px-3 text-xs font-medium text-[var(--e-accent-fg)] transition hover:brightness-105"
              >
                {restoring ? "恢复中…" : "登录"}
              </Link>
              <button
                type="button"
                onClick={() => setDrawer("settings")}
                aria-label="个人与偏好设置"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[var(--e-subtle)] text-xs font-semibold hover:bg-[var(--e-hover)]"
              >
                {profile.name.slice(0, 1) || "M"}
              </button>
            </div>
          )}
        </div>
      </header>

      {/* 1v1 实时音视频通话（TRTC） */}
      <ActiveCallOverlay />

      {/* 新消息实时顶部浮窗 */}
      <IncomingMessageBanner />

      {/* 主工作区（频道页自身三栏独立滚动，外层锁定 overflow-hidden；其余长文档页允许纵向滚动） */}
      <main
        ref={mainRef}
        className={`relative z-10 flex min-h-0 flex-1 flex-col ${
          isFixedChannelLayout ? "overflow-hidden" : "overflow-y-auto"
        }`}
      >
        {hubOpen ? (
          <CosmosHubView
            onOpenCreate={() => openCreateRef.current()}
            onOpenDiscover={() => openDiscoverRef.current()}
            onEnterCosmos={(key) => {
              if (key !== activeCosmosKey) setActiveChannelId("");
              setActiveCosmosKey(key);
              setColdStart(false);
              setHubOpen(false);
              setSpaceTab("channel");
            }}
          />
        ) : coldStart ? (
          <ColdStartSpace
            onOpenCreate={() => openCreateRef.current()}
            onOpenDiscover={() => openDiscoverRef.current()}
          />
        ) : spaceTab === "brief" ? (
          <CosmosBriefView
            onOpenInvite={() => setInviteOpen(true)}
            onOpenManage={(tab) => openManage(tab)}
            onOpenReport={(t) => setReportTarget(t)}
          />
        ) : spaceTab === "channel" ? (
          <ChannelWorkspace
            onOpenReport={(t) => setReportTarget(t)}
            onOpenAi={(req) => {
              setAiPanelRequest({ ...req, nonce: Date.now() });
            }}
            onOpenManageChannels={() => openManage("channels")}
          />
        ) : spaceTab === "forum" ? (
          <ForumWorkspace
            onOpenManagePosts={() => openManage("posts")}
            onReportPost={(target) => setReportTarget(target)}
          />
        ) : (
          <VoiceRoomView
            onReturnToVoice={returnToVoiceRoom}
            onManageChannels={() => openManage("channels")}
          />
        )}
      </main>

      {/* 移动端底部主导航栏（< md 显示，支持 iOS 安全区） */}
      {!coldStart && !hubOpen && (
        <nav
          aria-label="主导航"
          className="relative z-20 flex shrink-0 items-center justify-around border-t border-[var(--e-border)] bg-[var(--e-glass)] px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden"
        >
          {tabs.map((item) => {
            const active = spaceTab === item.key;
            const Icon =
              item.key === "brief"
                ? Compass
                : item.key === "channel"
                  ? Hash
                  : item.key === "forum"
                    ? FileText
                    : Radio;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setHubOpen(false);
                  if (
                    item.key === "channel" &&
                    channels.some((c) => c.id === activeChannelId && c.channelType === "voice")
                  ) {
                    setActiveChannelId(pickInitialChannelId(channels));
                  }
                  setSpaceTab(item.key);
                }}
                className={`relative flex min-w-[60px] cursor-pointer flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[11px] transition ${
                  active
                    ? "font-semibold text-[var(--e-accent)]"
                    : "font-medium text-[var(--e-muted)]"
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.2 : 1.8} />
                  {item.key === "channel" && totalChannelUnread > 0 && !active && (
                    <span className="absolute -top-1.5 -right-2.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--e-danger)] px-1 text-[9.5px] font-semibold tabular-nums text-white">
                      {totalChannelUnread > 99 ? "99+" : totalChannelUnread}
                    </span>
                  )}
                  {item.key === "voice" && joinedRoom && (
                    <span className="absolute -top-0.5 -right-1.5 flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--e-online)] opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--e-online)]" />
                    </span>
                  )}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      <FloatingVoiceDock
        visible={Boolean(joinedRoom && !isViewingJoinedVoiceRoom)}
        onReturnToVoice={returnToVoiceRoom}
      />

      <FloatingAiOrb />

      <CosmosInviteDialog
        open={inviteOpen}
        cosmos={currentCosmos}
        onClose={() => setInviteOpen(false)}
      />

      <CosmosManageModal
        open={manageOpen}
        initialTab={manageTab}
        onClose={() => setManageOpen(false)}
      />

      <SettingsDrawer onOpenReport={(t) => setReportTarget(t)} />

      <ReportDialog
        open={Boolean(reportTarget)}
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmitted={(payload) => handleReportSubmit(payload)}
      />

      {toast &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-full bg-slate-900/95 px-4 py-2 text-xs font-medium text-white shadow-xl backdrop-blur-md"
          >
            {toast}
          </div>,
          document.body,
        )}
    </div>
  );
}
