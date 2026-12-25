"use client";
/** 今日宇宙简报（Bento 仪表盘）：全量基于 @astro/sdk 真实封面、在线人数、置顶/精华帖、语音大厅、成员头衔、频道导航与私聊动态。 */
import { useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  ArrowRight,
  ChevronRight,
  FileText,
  Flag,
  Hash,
  Heart,
  Link2,
  Lock,
  LogOut,
  MessageSquare,
  Mic,
  Pin,
  Radio,
  ShieldAlert,
  Sparkles,
  UserPlus,
  Users,
  VolumeX,
} from "lucide-react";
import {
  activeChannelIdAtom,
  activeCosmosKeyAtom,
  activeForumChannelIdAtom,
  activeForumPostIdAtom,
  channelGroupsAtom,
  channelsAtom,
  coldStartModeAtom,
  cosmosListAtom,
  cosmosMembersAtom,
  forumPostsAtom,
  forumReturnTabAtom,
  joinRequestsAtom,
  personaAtom,
  rolesAtom,
  toastAtom,
} from "../model/mistoStore";
import {
  canAccessChannel,
  hasPermission,
  resolveCommunityRoleName,
} from "../permissions";
import type { ManageTab } from "./CosmosManageModal";
import { CosmosMemberDirectoryDialog } from "./CosmosMemberDirectoryDialog";
import { activeSpaceTabAtom } from "@/shared/state/appAtoms";
import { useI18n } from "@/shared/i18n";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { featureFlags } from "@/shared/config/features";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import type { ReportTarget } from "@/features/safety/ReportDialog";
import { useVoiceRoom } from "@/features/voice/model/VoiceRoomProvider";

interface CosmosBriefViewProps {
  onOpenInvite?: () => void;
  onOpenManage?: (tab: ManageTab) => void;
  onOpenReport?: (target: ReportTarget) => void;
}

function formatCompactCount(count: number): string {
  if (count >= 10000) {
    return `${(count / 10000).toFixed(1).replace(/\.0$/, "")}万`;
  }
  return count.toLocaleString();
}

export function CosmosBriefView({
  onOpenInvite,
  onOpenManage,
  onOpenReport,
}: CosmosBriefViewProps) {
  const { t } = useI18n();
  const { client, user } = useMistoSdk();
  const [cosmosList, setCosmosList] = useAtom(cosmosListAtom);
  const [activeKey, setActiveKey] = useAtom(activeCosmosKeyAtom);
  const [joiningCosmos, setJoiningCosmos] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [leavingCosmos, setLeavingCosmos] = useState(false);
  const groups = useAtomValue(channelGroupsAtom);
  const channels = useAtomValue(channelsAtom);
  const posts = useAtomValue(forumPostsAtom);
  const members = useAtomValue(cosmosMembersAtom);
  const joinRequests = useAtomValue(joinRequestsAtom);
  const persona = useAtomValue(personaAtom);
  const roles = useAtomValue(rolesAtom);

  const setTab = useSetAtom(activeSpaceTabAtom);
  const setColdStart = useSetAtom(coldStartModeAtom);
  const setActiveChannelId = useSetAtom(activeChannelIdAtom);
  const setActiveForumChannelId = useSetAtom(activeForumChannelIdAtom);
  const setActiveForumPostId = useSetAtom(activeForumPostIdAtom);
  const setForumReturnTab = useSetAtom(forumReturnTabAtom);
  const setToast = useSetAtom(toastAtom);
  const { joinedRoom } = useVoiceRoom();
  const [memberDirOpen, setMemberDirOpen] = useState(false);

  const current = cosmosList.find((c) => c.key === activeKey) ?? cosmosList[0];
  if (!current) return null;

  const isOwner = persona === "owner" || Boolean(current.ownerId && current.ownerId === user?.userId);

  const handleLeaveCurrent = async () => {
    if (leavingCosmos) return;
    setLeavingCosmos(true);
    try {
      if (client) {
        await client.cmty.leave(current.key);
      }
      setCosmosList((prev) =>
        prev.map((c) =>
          c.key === current.key
            ? { ...c, joined: false, members: Math.max(0, c.members - 1) }
            : c,
        ),
      );
      setLeaveConfirmOpen(false);
      const nextJoined = cosmosList.find((c) => c.joined && c.key !== current.key);
      if (nextJoined) {
        setActiveKey(nextJoined.key);
      } else {
        setActiveKey("");
        setColdStart(true);
      }
      setToast(`已退出「${current.name}」`);
    } catch (err) {
      setToast(err instanceof Error ? `退出社群失败：${err.message}` : "退出社群失败");
    } finally {
      setLeavingCosmos(false);
    }
  };

  const handleJoinCurrent = async () => {
    if (joiningCosmos) return;
    setJoiningCosmos(true);
    try {
      if (client) {
        await client.cmty.join({ communityId: current.key });
        if (current.accessRule === "apply") {
          setToast("已提交入群申请，等待管理员审核");
          return;
        }
      }
      setCosmosList((prev) =>
        prev.map((c) =>
          c.key === current.key ? { ...c, joined: true, members: c.members + 1 } : c,
        ),
      );
      setToast(`已加入「${current.name}」`);
    } catch (err) {
      setToast(err instanceof Error ? `加入社群失败：${err.message}` : "加入社群失败");
    } finally {
      setJoiningCosmos(false);
    }
  };

  const visibleChannels = channels.filter((c) =>
    canAccessChannel(c, user?.userId ?? "", persona),
  );
  const textChannels = visibleChannels.filter((c) => c.channelType !== "voice");
  const voiceChannels = visibleChannels.filter((c) => c.channelType === "voice");

  const featuredPosts = posts
    .slice()
    .sort((a, b) => {
      const pinDiff = Number(b.pinned) - Number(a.pinned);
      if (pinDiff !== 0) return pinDiff;
      return Number(b.essence) - Number(a.essence);
    })
    .slice(0, 5);

  const canApproveJoin =
    persona === "owner" || persona === "admin" || hasPermission(persona, "approve_join", roles);
  const canManagePosts =
    persona === "owner" || persona === "admin" || hasPermission(persona, "manage_posts", roles);
  const pendingReviewPostsCount = posts.filter((p) => p.previewable && !p.previewApproved).length;
  const showAdminTodo =
    (canApproveJoin && joinRequests.length > 0) || (canManagePosts && pendingReviewPostsCount > 0);
  const totalMemberCount = current.members || members.length;
  const totalOnlineCount = current.joined
    ? Math.max(0, current.online)
    : members.filter((m) => m.online === true).length;

  // 优先展示当前在线成员，再按自定义头衔或管理身份排序
  const highlightedMembers = members
    .slice()
    .sort((a, b) => {
      const onlineDiff = Number(b.online === true) - Number(a.online === true);
      if (onlineDiff !== 0) return onlineDiff;
      const rank = (code: string, name?: string) =>
        code === "owner" ? 4 : code === "admin" ? 3 : name && name !== "社群成员" ? 2 : 1;
      return rank(b.roleCode, b.roleName) - rank(a.roleCode, a.roleName);
    })
    .slice(0, 8);

  const openPostDetail = (postId: string, channelId?: string) => {
    setActiveForumChannelId(channelId || "all");
    setActiveForumPostId(postId);
    setForumReturnTab(null);
    setTab("forum");
  };

  const enterTextChannel = (channelId?: string) => {
    if (channelId) setActiveChannelId(channelId);
    setTab("channel");
  };

  const enterVoiceChannel = (channelId?: string) => {
    if (channelId) setActiveChannelId(channelId);
    setTab("voice");
  };

  const groupIds = new Set(groups.map((g) => g.id));
  const groupedSections = [
    ...groups
      .map((g) => ({
        id: g.id,
        name: g.name,
        items: textChannels.filter((c) => c.groupId === g.id),
      }))
      .filter((s) => s.items.length > 0),
    ...(textChannels.some((c) => !groupIds.has(c.groupId))
      ? [
          {
            id: "__ungrouped__",
            name: t("brief_channels_title"),
            items: textChannels.filter((c) => !groupIds.has(c.groupId)),
          },
        ]
      : []),
  ];

  const accessBadge =
    current.accessRule === "invite"
      ? t("manage_access_invite")
      : current.accessRule === "apply"
        ? t("manage_access_apply")
        : t("manage_access_open");

  return (
    <section className="mx-auto w-full max-w-[1180px] space-y-5 overflow-y-auto px-5 py-6 sm:px-8">
      {/* 1. 沉浸式社群 Hero 封面卡 */}
      <div className="misto-enter overflow-hidden rounded-[22px] border border-[var(--e-border)] bg-[var(--e-glass)] backdrop-blur-xl shadow-[var(--e-shadow)]">
        <div
          className="relative h-28 w-full sm:h-36"
          style={{ background: current.gradient }}
        >
          {current.bannerUrl && (
            <img
              src={current.bannerUrl}
              alt={current.name}
              className="h-full w-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent" />
          <div className="absolute top-3.5 right-4 flex items-center gap-1.5">
            {current.cat && (
              <span className="rounded-full bg-black/35 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-md">
                {current.cat}
              </span>
            )}
            <span className="rounded-full bg-black/35 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-md">
              {current.vis === "私密" ? t("common_private") : t("common_public")} · {accessBadge}
            </span>
          </div>
        </div>

        <div className="px-6 pb-5 pt-0">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="flex min-w-0 items-end gap-4">
              <div className="-mt-8 shrink-0">
                <MistoAvatar
                  src={current.avatarUrl}
                  fallback={current.avatar}
                  bg={current.themeColor || current.gradient}
                  alt={current.name}
                  className="h-16 w-16 rounded-[18px] text-xl ring-4 ring-[var(--e-surface)] shadow-md"
                />
              </div>
              <div className="min-w-0 pt-2">
                <h1 className="truncate text-[22px] font-bold tracking-tight text-[var(--e-ink)]">
                  {current.name}
                </h1>
                <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--e-muted)]">
                  {current.desc}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {!current.joined ? (
                <Button
                  variant="primary"
                  size="md"
                  disabled={joiningCosmos}
                  onClick={() => void handleJoinCurrent()}
                >
                  <UserPlus size={14} />
                  <span>
                    {joiningCosmos
                      ? "加入中…"
                      : current.accessRule === "apply"
                        ? "申请加入社群"
                        : "加入社群"}
                  </span>
                </Button>
              ) : (
                <Button
                  variant="glass"
                  size="md"
                  onClick={() => {
                    if (onOpenInvite) {
                      onOpenInvite();
                    } else {
                      void navigator.clipboard?.writeText(
                        `${window.location.origin}/?cosmos=${current.key}`,
                      );
                      setToast(`已复制「${current.name}」邀请链接`);
                    }
                  }}
                >
                  <Link2 size={14} />
                  <span>{t("brief_invite_friends")}</span>
                </Button>
              )}
              <Button
                variant={current.joined ? "primary" : "glass"}
                size="md"
                onClick={() => enterTextChannel(textChannels[0]?.id)}
              >
                <span>{current.joined ? t("brief_enter_lobby") : "访客看聊天"}</span>
                <ArrowRight size={14} />
              </Button>
              {current.joined && !isOwner && (
                <Button
                  variant="ghost"
                  size="md"
                  title="退出当前社群"
                  onClick={() => setLeaveConfirmOpen(true)}
                  className="text-[var(--e-muted)] hover:text-[var(--e-danger)]"
                >
                  <LogOut size={14} />
                  <span>退出社群</span>
                </Button>
              )}
              {onOpenReport && (
                <Button
                  variant="ghost"
                  size="md"
                  title="举报当前社群"
                  onClick={() =>
                    onOpenReport({
                      label: `社群：${current.name}`,
                      kind: "community",
                      targetId: current.key,
                    })
                  }
                >
                  <Flag size={14} />
                  <span>举报</span>
                </Button>
              )}
            </div>
          </div>

          {/* 实时核心指标胶囊 */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--e-border)] pt-3.5 text-[12px]">
            <span
              title={totalOnlineCount.toLocaleString()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--e-success-soft)] px-3 py-1 font-medium text-[var(--e-success)]"
            >
              <span className="h-2 w-2 rounded-full bg-[var(--e-online)]" />
              {t("brief_online_count", { count: formatCompactCount(totalOnlineCount) })}
            </span>
            <span
              title={totalMemberCount.toLocaleString()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--e-subtle)] px-3 py-1 font-medium text-[var(--e-ink2)]"
            >
              <Users className="h-3.5 w-3.5 text-[var(--e-muted)]" />
              {t("brief_members_count", { count: formatCompactCount(totalMemberCount) })}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--e-subtle)] px-3 py-1 font-medium text-[var(--e-ink2)]">
              <Hash className="h-3.5 w-3.5 text-[var(--e-muted)]" />
              {t("brief_channels_count", { count: visibleChannels.length })}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--e-subtle)] px-3 py-1 font-medium text-[var(--e-ink2)]">
              <FileText className="h-3.5 w-3.5 text-[var(--e-muted)]" />
              {t("brief_posts_count", { count: posts.length })}
            </span>
          </div>
        </div>
      </div>

      {/* 2. 管理员待办提醒条（有待审批申请或待审帖子时显示） */}
      {showAdminTodo && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[rgba(217,119,6,0.25)] bg-[rgba(217,119,6,0.08)] px-4 py-3 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#b45309]">
              <ShieldAlert className="h-4 w-4" />
              {t("brief_admin_todo")}
            </span>
            {canApproveJoin && joinRequests.length > 0 && (
              <span className="rounded-full bg-[var(--e-surface)] px-2.5 py-0.5 font-medium text-[var(--e-ink)]">
                {t("brief_pending_joins", { count: joinRequests.length })}
              </span>
            )}
            {canManagePosts && pendingReviewPostsCount > 0 && (
              <span className="rounded-full bg-[var(--e-surface)] px-2.5 py-0.5 font-medium text-[var(--e-ink)]">
                {t("brief_pending_posts", { count: pendingReviewPostsCount })}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {canApproveJoin && joinRequests.length > 0 && onOpenManage && (
              <Button variant="glass" size="sm" onClick={() => onOpenManage("safety")}>
                {t("brief_review_now")}
              </Button>
            )}
            {canManagePosts && pendingReviewPostsCount > 0 && onOpenManage && (
              <Button variant="soft" size="sm" onClick={() => onOpenManage("posts")}>
                {t("forum_manage_posts")}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* 3. 主 Bento 网格：左 2/3 置顶与精选帖子 + 右 1/3 语音大厅与成员墙 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* 左侧：置顶与精选帖子 */}
        <article className="flex flex-col rounded-[20px] border border-[var(--e-border)] bg-[var(--e-glass)] p-5 backdrop-blur-xl shadow-[var(--e-shadow)]">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--e-active)] text-[var(--e-accent)]">
                <Sparkles className="h-4 w-4" />
              </span>
              <h2 className="text-[15px] font-bold text-[var(--e-ink)]">
                {t("brief_featured_posts")}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveForumPostId(null);
                setTab("forum");
              }}
              className="inline-flex cursor-pointer items-center gap-0.5 text-[12px] font-medium text-[var(--e-accent)] hover:underline"
            >
              <span>{t("brief_view_all")}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {featuredPosts.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-[14px] border border-dashed border-[var(--e-border)] bg-[var(--e-surface-soft)]/50 py-12 text-center">
              <p className="text-[13.5px] font-medium text-[var(--e-ink2)]">
                {t("brief_no_posts")}
              </p>
              <p className="mt-1 text-[12px] text-[var(--e-muted)]">{t("brief_no_posts_hint")}</p>
              <Button
                variant="soft"
                size="sm"
                className="mt-3"
                onClick={() => {
                  setActiveForumPostId(null);
                  setTab("forum");
                }}
              >
                {t("brief_enter_forum")}
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--e-border)]">
              {featuredPosts.map((post) => (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => openPostDetail(post.id, post.channelId)}
                  className="group flex w-full cursor-pointer items-start justify-between gap-3 py-3 text-left transition first:pt-1 last:pb-1 hover:opacity-90"
                >
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10.5px] font-semibold">
                      {post.pinned && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-[var(--e-accent-soft)] px-1.5 py-0.5 text-[var(--e-accent)]">
                          <Pin className="h-2.5 w-2.5" />
                          {t("forum_pinned_badge")}
                        </span>
                      )}
                      {post.essence && (
                        <span className="rounded bg-[var(--e-ai-soft)] px-1.5 py-0.5 text-[var(--e-ai)]">
                          {t("forum_essence_badge")}
                        </span>
                      )}
                      {post.channelName && (
                        <span className="rounded bg-[var(--e-subtle)] px-1.5 py-0.5 font-medium text-[var(--e-muted)]">
                          #{post.channelName}
                        </span>
                      )}
                      <span className="font-normal text-[var(--e-muted)]">
                        {post.author} · {post.time}
                      </span>
                    </div>
                    <div className="truncate text-[14px] font-semibold text-[var(--e-ink)] transition group-hover:text-[var(--e-accent)]">
                      {post.title}
                    </div>
                    {post.aiSummary && (
                      <p className="mt-0.5 line-clamp-1 text-[12px] text-[var(--e-muted)]">
                        {post.aiSummary}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5 pt-1 text-[11.5px] tabular-nums text-[var(--e-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Heart className="h-3 w-3" />
                      {post.likes}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" />
                      {Math.max(post.commentCount ?? 0, post.comments.length)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </article>

        {/* 右侧：实时语音大厅 + 活跃成员墙 */}
        <div className="flex flex-col gap-5">
          {featureFlags.enablePublicVoice && (
            <article className="rounded-[20px] border border-[var(--e-border)] bg-[var(--e-glass)] p-5 backdrop-blur-xl shadow-[var(--e-shadow)]">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--e-success-soft)] text-[var(--e-online)]">
                    <Radio className="h-4 w-4" />
                  </span>
                  <h2 className="text-[15px] font-bold text-[var(--e-ink)]">
                    {t("brief_voice_lobby")}
                  </h2>
                </div>
                <span className="text-[11.5px] tabular-nums text-[var(--e-muted)]">
                  {voiceChannels.length}
                </span>
              </div>

              {voiceChannels.length === 0 ? (
                <p className="py-4 text-center text-[12px] text-[var(--e-muted)]">
                  {t("brief_no_voice_rooms")}
                </p>
              ) : (
                <div className="space-y-2">
                  {voiceChannels.slice(0, 4).map((vc) => {
                    const isLiveHere = joinedRoom?.channelId === vc.id;
                    return (
                      <button
                        key={vc.id}
                        type="button"
                        onClick={() => enterVoiceChannel(vc.id)}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[12px] border px-3 py-2.5 text-left transition ${
                          isLiveHere
                            ? "border-[var(--e-online)]/40 bg-[var(--e-success-soft)]"
                            : "border-[var(--e-border)] bg-[var(--e-surface)] hover:border-[var(--e-accent)]/40"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Mic
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isLiveHere ? "text-[var(--e-success)]" : "text-[var(--e-muted)]"
                            }`}
                          />
                          <span className="truncate text-[13px] font-medium text-[var(--e-ink)]">
                            {vc.name}
                          </span>
                        </div>
                        {isLiveHere ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--e-surface)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--e-success)]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--e-online)]" />
                            {t("channel_in_call")}
                          </span>
                        ) : (
                          <span className="shrink-0 text-[11px] font-medium text-[var(--e-accent)]">
                            {t("brief_enter_voice")}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </article>
          )}

          {/* 社群成员墙 */}
          <article className="rounded-[20px] border border-[var(--e-border)] bg-[var(--e-glass)] p-5 backdrop-blur-xl shadow-[var(--e-shadow)]">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--e-subtle)] text-[var(--e-ink2)]">
                  <Users className="h-4 w-4" />
                </span>
                <h2 className="text-[15px] font-bold text-[var(--e-ink)]">
                  {t("brief_active_members")}
                </h2>
              </div>
              <span
                title={totalMemberCount.toLocaleString()}
                className="text-[11.5px] tabular-nums text-[var(--e-muted)]"
              >
                {formatCompactCount(totalMemberCount)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {highlightedMembers.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center gap-2 rounded-[11px] border border-[var(--e-border)] bg-[var(--e-surface)] px-2.5 py-2"
                >
                  <div className="relative shrink-0">
                    <MistoAvatar
                      src={m.avatarUrl}
                      fallback={m.avatar}
                      bg={m.color}
                      alt={m.name}
                      className="h-7 w-7 rounded-full text-[11px]"
                    />
                    <span
                      title={m.online ? "在线" : "离线"}
                      className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--e-surface)] ${
                        m.online ? "bg-[var(--e-online)]" : "bg-[var(--e-border-strong)]"
                      }`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold text-[var(--e-ink)]">
                      {m.name}
                    </div>
                    <div className="truncate text-[10.5px] text-[var(--e-muted)]">
                      {resolveCommunityRoleName(roles, m.roleCode, m.roleName)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {totalMemberCount > highlightedMembers.length && (
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--e-border)] pt-2.5 text-[11.5px] text-[var(--e-muted)]">
                <span>仅展示核心与部分活跃成员</span>
                <button
                  type="button"
                  onClick={() => setMemberDirOpen(true)}
                  className="cursor-pointer font-medium text-[var(--e-accent)] hover:underline"
                >
                  查看全部 {formatCompactCount(totalMemberCount)} 人
                </button>
              </div>
            )}
          </article>
        </div>
      </div>

      {/* 4. 底部通栏：频道快速导航（1v1 私聊已迁移至网站首页） */}
      <article
        className="misto-enter rounded-[20px] border border-[var(--e-border)] bg-[var(--e-glass)] p-5 backdrop-blur-xl shadow-[var(--e-shadow)]"
        style={{ animationDelay: "90ms" }}
      >
        <div className="mb-3.5 flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[var(--e-ink)]">
            {t("brief_channel_directory")}
          </h2>
          <span className="text-[11.5px] text-[var(--e-muted)]">
            {t("brief_channels_count", { count: textChannels.length })}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {groupedSections.map((sec) => (
            <div
              key={sec.id}
              className="rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface-soft)]/55 p-3.5"
            >
              <div className="mb-2 text-[11.5px] font-semibold text-[var(--e-muted)]">
                {sec.name}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {sec.items.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => enterTextChannel(ch.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--e-ink2)] transition hover:-translate-y-0.5 hover:border-[var(--e-accent)]/50 hover:text-[var(--e-accent)]"
                  >
                    {ch.isPrivate ? (
                      <Lock className="h-3 w-3 opacity-70" />
                    ) : (
                      <Hash className="h-3 w-3 opacity-70" />
                    )}
                    <span>{ch.name}</span>
                    {ch.speakMode === "admin_only" && (
                      <span
                        title="全员禁言中"
                        className="inline-flex items-center gap-0.5 rounded bg-[rgba(217,119,6,0.12)] px-1 py-0.5 text-[10px] font-medium text-[#b45309]"
                      >
                        <VolumeX className="h-2.5 w-2.5" />
                        禁言
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </article>
      {/* 面向全体成员的社群成员列表弹窗（不跳转管理后台） */}
      <CosmosMemberDirectoryDialog
        open={memberDirOpen}
        onClose={() => setMemberDirOpen(false)}
        communityId={current.key}
        communityName={current.name}
        ownerId={current.ownerId}
        roles={roles}
      />

      <Dialog
        open={leaveConfirmOpen}
        onClose={() => setLeaveConfirmOpen(false)}
        title="退出当前社群"
        size="sm"
        footer={
          <>
            <Button variant="glass" onClick={() => setLeaveConfirmOpen(false)}>
              取消
            </Button>
            <Button
              variant="danger"
              disabled={leavingCosmos}
              onClick={() => void handleLeaveCurrent()}
            >
              {leavingCosmos ? "退出中…" : "确认退出"}
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[var(--e-ink2)]">
          确认退出「{current.name}」吗？退出后将不再接收该社群的消息推送，公开社群仍可随时重新加入。
        </p>
      </Dialog>
    </section>
  );
}
