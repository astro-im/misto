"use client";
/** 网站首页（兴趣社区氛围广场）：去工作台化设计 — 通透问候 + 横向好友私聊故事条 + 全幅海报式社群墙 + 分类兴趣发现流。 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  ArrowRight,
  ArrowUpRight,
  Compass,
  Link2,
  Plus,
  UserPlus,
  Users,
} from "lucide-react";
import {
  activeCosmosKeyAtom,
  activeDmPeerIdAtom,
  coldStartModeAtom,
  cosmosListAtom,
  dmPeersAtom,
  friendRequestsAtom,
  profileInfoAtom,
  toastAtom,
} from "../model/mistoStore";
import { activeSpaceTabAtom, drawerAtom } from "@/shared/state/appAtoms";
import { useI18n } from "@/shared/i18n";
import { Button } from "@/shared/ui/Button";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";

function getGreeting(locale: string): string {
  const h = new Date().getHours();
  if (locale === "en") {
    if (h < 12) return "Good morning";
    if (h < 18) return "Good afternoon";
    return "Good evening";
  }
  if (locale === "ja") {
    if (h < 11) return "おはようございます";
    if (h < 18) return "こんにちは";
    return "こんばんは";
  }
  if (h < 6) return "夜深了";
  if (h < 12) return "早安";
  if (h < 18) return "下午好";
  return "晚上好";
}

export function CosmosHubView({
  onOpenDiscover,
  onOpenCreate,
  onEnterCosmos,
}: {
  onOpenDiscover: () => void;
  onOpenCreate: () => void;
  onEnterCosmos: (key: string) => void;
}) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const { client, user } = useMistoSdk();
  const [cosmosList, setCosmosList] = useAtom(cosmosListAtom);
  const [activeKey] = useAtom(activeCosmosKeyAtom);
  const [peers, setPeers] = useAtom(dmPeersAtom);
  const [friendRequests, setFriendRequests] = useAtom(friendRequestsAtom);
  const profile = useAtomValue(profileInfoAtom);
  const setColdStart = useSetAtom(coldStartModeAtom);
  const setSpaceTab = useSetAtom(activeSpaceTabAtom);
  const setDrawer = useSetAtom(drawerAtom);
  const setActiveDmPeerId = useSetAtom(activeDmPeerIdAtom);
  const setToast = useSetAtom(toastAtom);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [selectedCat, setSelectedCat] = useState<string>("ALL");
  const [showFriendReqs, setShowFriendReqs] = useState(false);

  const joined = cosmosList.filter((c) => c.joined);
  const joinedKeysSignature = joined.map((c) => c.key).join(",");

  // 进入社群大厅时对已加入社群做单次 CMTY/onlineCount 边界校准（零轮询，不查未加入社群）
  useEffect(() => {
    if (!client || !joinedKeysSignature) return;
    let cancelled = false;
    const keys = joinedKeysSignature.split(",").filter(Boolean);
    void Promise.allSettled(keys.map((id) => client.cmty.onlineCount(id))).then((results) => {
      if (cancelled) return;
      const countMap = new Map<string, number>();
      results.forEach((res, idx) => {
        if (res.status === "fulfilled" && typeof res.value?.onlineCount === "number") {
          countMap.set(keys[idx], Math.max(0, res.value.onlineCount));
        }
      });
      if (countMap.size === 0) return;
      setCosmosList((prev) => {
        let changed = false;
        const next = prev.map((c) => {
          const updated = countMap.get(c.key);
          if (updated === undefined || c.online === updated) return c;
          changed = true;
          return { ...c, online: updated };
        });
        return changed ? next : prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [client, joinedKeysSignature, setCosmosList]);
  const allDiscoverable = cosmosList.filter((c) => !c.joined);
  const categories = Array.from(new Set(allDiscoverable.map((c) => c.cat).filter(Boolean)));
  const discoverable = allDiscoverable
    .filter((c) => selectedCat === "ALL" || c.cat === selectedCat)
    .slice(0, 9);

  const displayName = user?.nickname || profile.name || "Misto";
  const sortedPeers = peers
    .slice()
    .sort((a, b) => b.unread - a.unread || Number(b.online) - Number(a.online))
    .slice(0, 12);

  async function handleJoinAndEnter(key: string) {
    const target = cosmosList.find((c) => c.key === key);
    if (client) {
      try {
        await client.cmty.join({ communityId: key });
      } catch (err) {
        setToast(err instanceof Error ? `加入失败：${err.message}` : "加入社群失败");
        return;
      }
    }
    setCosmosList((prev) =>
      prev.map((c) => (c.key === key ? { ...c, joined: true, members: c.members + 1 } : c)),
    );
    setColdStart(false);
    setSpaceTab("brief");
    onEnterCosmos(key);
    if (target) setToast(`已加入「${target.name}」`);
  }

  async function handleFriendReq(id: string, requesterId: string, name: string, approve: boolean) {
    if (client) {
      try {
        if (approve) {
          await client.contact.acceptFriendRequest(id);
        } else {
          await client.contact.rejectFriendRequest(id);
        }
      } catch (err) {
        setToast(err instanceof Error ? `操作失败：${err.message}` : "处理好友申请失败");
        return;
      }
    }
    setFriendRequests((prev) => prev.filter((r) => r.id !== id));
    if (approve) {
      setPeers((prev) =>
        prev.some((p) => p.id === requesterId)
          ? prev
          : [
              {
                id: requesterId,
                name,
                avatar: Array.from(name.trim())[0] || "友",
                color: "#5B5BF0",
                online: true,
                unread: 0,
                pinned: false,
                preview: "已成为好友，打个招呼吧",
                time: "刚刚",
                msgs: [],
              },
              ...prev,
            ],
      );
      setToast(`已同意 ${name} 的好友申请`);
    } else {
      setToast("已忽略该好友申请");
    }
  }

  function submitInviteJump(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = inviteCodeInput.trim();
    if (!cleaned) return;
    router.push(`/invite/?code=${encodeURIComponent(cleaned)}`);
  }

  return (
    <section className="mx-auto w-full max-w-[1160px] space-y-10 px-6 py-9 sm:px-10">
      {/* 1. 无边框通透问候头（杂志感排版，告别工作台卡片框） */}
      <header className="misto-enter flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--e-ink)] sm:text-[32px]">
            {getGreeting(locale)}，{displayName}
          </h1>
          <p className="mt-1 text-[13.5px] text-[var(--e-muted)]">
            {joined.length > 0
              ? t("hub_joined_count", { count: joined.length })
              : t("hub_no_joined_hint")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setInviteOpen((v) => !v)}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--e-border-strong)] bg-[var(--e-glass)] px-3.5 text-[12.5px] font-medium text-[var(--e-ink2)] backdrop-blur-md transition hover:border-[var(--e-accent)]/50 hover:text-[var(--e-accent)]"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{t("hub_enter_invite_code")}</span>
          </button>
          <button
            type="button"
            onClick={onOpenCreate}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--e-ink)] px-4 text-[12.5px] font-semibold text-[var(--e-bg)] shadow-sm transition hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t("switcher_create")}</span>
          </button>
        </div>
      </header>

      {/* 邀请码直达胶囊输入条 */}
      {inviteOpen && (
        <form
          onSubmit={submitInviteJump}
          className="misto-enter -mt-5 flex max-w-[480px] items-center gap-2 rounded-full border border-[var(--e-border-strong)] bg-[var(--e-surface)] p-1.5 pl-4 shadow-sm"
        >
          <Link2 className="h-4 w-4 shrink-0 text-[var(--e-accent)]" />
          <input
            value={inviteCodeInput}
            onChange={(e) => setInviteCodeInput(e.target.value)}
            autoFocus
            placeholder={t("hub_invite_placeholder")}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--e-ink)] outline-none"
          />
          <Button type="submit" variant="primary" size="sm" className="rounded-full">
            <span>{t("hub_go")}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </form>
      )}

      {/* 2. 横向好友与 1v1 私聊故事条（轻社交感，点头像即滑出私聊） */}
      <section className="misto-enter space-y-3" style={{ animationDelay: "40ms" }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[13px] font-semibold tracking-wide text-[var(--e-muted)] uppercase">
              {t("brief_dm_title")}
            </h2>
            {friendRequests.length > 0 && (
              <button
                type="button"
                onClick={() => setShowFriendReqs((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[rgba(217,119,6,0.12)] px-2.5 py-0.5 text-[11px] font-semibold text-[#b45309] transition hover:bg-[rgba(217,119,6,0.2)]"
              >
                <UserPlus className="h-3 w-3" />
                <span>{t("drawer_friend_requests", { count: friendRequests.length })}</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveDmPeerId(null);
              setDrawer("messages");
            }}
            className="cursor-pointer text-[12px] font-medium text-[var(--e-muted)] transition hover:text-[var(--e-accent)]"
          >
            {t("brief_open_dm")}
          </button>
        </div>

        {/* 待处理好友申请展开条 */}
        {showFriendReqs && friendRequests.length > 0 && (
          <div className="misto-enter flex flex-wrap gap-2.5">
            {friendRequests.map((req) => (
              <div
                key={req.id}
                className="flex items-center gap-3 rounded-full border border-[rgba(217,119,6,0.25)] bg-[var(--e-surface)] py-1.5 pr-2 pl-3.5 text-[12.5px] shadow-xs"
              >
                <span className="font-semibold text-[var(--e-ink)]">{req.name}</span>
                <span className="max-w-[160px] truncate text-[11.5px] text-[var(--e-muted)]">
                  {req.note}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleFriendReq(req.id, req.requesterId, req.name, false)}
                  >
                    {t("drawer_ignore")}
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void handleFriendReq(req.id, req.requesterId, req.name, true)}
                  >
                    {t("drawer_approve")}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-4 overflow-x-auto pb-2 pt-1">
          {sortedPeers.map((peer) => (
            <button
              key={peer.id}
              type="button"
              onClick={() => {
                setActiveDmPeerId(peer.id);
                setDrawer("messages");
              }}
              className="group flex w-[68px] shrink-0 cursor-pointer flex-col items-center gap-1.5 text-center"
            >
              <div className="relative">
                <div
                  className={`flex items-center justify-center rounded-full p-[2.5px] transition duration-200 group-hover:scale-105 ${
                    peer.unread > 0
                      ? "bg-gradient-to-tr from-[#6366f1] via-[#a855f7] to-[#ec4899]"
                      : peer.online
                        ? "bg-[var(--e-online)]/60"
                        : "bg-[var(--e-border-strong)]"
                  }`}
                >
                  <MistoAvatar
                    src={peer.avatarUrl}
                    fallback={peer.avatar}
                    bg={peer.color}
                    alt={peer.name}
                    className="h-12 w-12 rounded-full text-[15px] ring-2 ring-[var(--e-bg)]"
                  />
                </div>
                {peer.unread > 0 ? (
                  <span className="absolute -top-0.5 -right-0.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--e-accent)] px-1 text-[10px] font-bold text-white ring-2 ring-[var(--e-bg)]">
                    {peer.unread}
                  </span>
                ) : peer.online ? (
                  <span className="absolute right-0.5 bottom-0.5 h-3 w-3 rounded-full border-2 border-[var(--e-bg)] bg-[var(--e-online)]" />
                ) : null}
              </div>
              <span className="w-full truncate text-[11.5px] font-medium text-[var(--e-ink2)] transition group-hover:text-[var(--e-ink)]">
                {peer.name}
              </span>
            </button>
          ))}

          {/* 添加好友快捷圆钮 */}
          <button
            type="button"
            onClick={() => setDrawer("contacts")}
            className="group flex w-[68px] shrink-0 cursor-pointer flex-col items-center gap-1.5 text-center"
          >
            <span className="flex h-[53px] w-[53px] items-center justify-center rounded-full border border-dashed border-[var(--e-border-strong)] bg-[var(--e-glass)] text-[var(--e-muted)] transition group-hover:border-[var(--e-accent)] group-hover:text-[var(--e-accent)]">
              <UserPlus className="h-5 w-5" />
            </span>
            <span className="w-full truncate text-[11.5px] text-[var(--e-muted)] group-hover:text-[var(--e-accent)]">
              {t("drawer_add_friend")}
            </span>
          </button>
        </div>
      </section>

      {/* 3. 我常去的社群：全幅沉浸式海报卡片墙 */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-bold tracking-tight text-[var(--e-ink)]">
            {t("hub_my_communities")}
          </h2>
          <span className="text-[12px] tabular-nums text-[var(--e-muted)]">{joined.length}</span>
        </div>

        {joined.length === 0 ? (
          <div className="misto-enter rounded-[24px] border border-dashed border-[var(--e-border)] bg-[var(--e-glass)] px-6 py-14 text-center backdrop-blur-xl">
            <p className="text-[15px] font-semibold text-[var(--e-ink)]">{t("hub_no_joined")}</p>
            <p className="mt-1.5 text-[13px] text-[var(--e-muted)]">{t("hub_no_joined_hint")}</p>
            <div className="mt-5 flex justify-center gap-2.5">
              <Button variant="glass" size="md" onClick={onOpenDiscover}>
                <Compass className="h-4 w-4" />
                <span>{t("switcher_discover")}</span>
              </Button>
              <Button variant="primary" size="md" onClick={onOpenCreate}>
                <Plus className="h-4 w-4" />
                <span>{t("switcher_create")}</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {joined.map((c, idx) => {
              const isCurrent = c.key === activeKey;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => onEnterCosmos(c.key)}
                  style={{ animationDelay: `${Math.min(idx, 6) * 50}ms` }}
                  className={`misto-enter group relative flex h-[232px] cursor-pointer flex-col justify-between overflow-hidden rounded-[24px] p-5 text-left text-white shadow-[0_14px_36px_rgba(15,18,36,0.12)] transition duration-300 hover:-translate-y-1.5 hover:shadow-[0_22px_48px_rgba(15,18,36,0.2)] ${
                    isCurrent ? "ring-2 ring-[var(--e-accent)] ring-offset-2 ring-offset-[var(--e-bg)]" : ""
                  }`}
                >
                  {/* 全幅背景图 / 柔和星云渐变 */}
                  <div
                    className="absolute inset-0 transition duration-500 group-hover:scale-105"
                    style={{ background: c.gradient }}
                  >
                    {c.bannerUrl && (
                      <img
                        src={c.bannerUrl}
                        alt={c.name}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  {/* 细腻底部暗角渐层，保证文字清晰且画面通透 */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/78 via-black/28 to-black/10" />

                  {/* 顶部角标行 */}
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {c.cat && (
                        <span className="rounded-full bg-white/18 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-md">
                          {c.cat}
                        </span>
                      )}
                      {isCurrent && (
                        <span className="rounded-full bg-[var(--e-accent)] px-2.5 py-0.5 text-[10.5px] font-semibold text-white">
                          {t("hub_current_badge")}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition group-hover:bg-white/25">
                      <ArrowUpRight className="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </span>
                  </div>

                  {/* 底部海报信息区 */}
                  <div className="relative z-10 space-y-2.5">
                    <div className="flex items-center gap-3">
                      <MistoAvatar
                        src={c.avatarUrl}
                        fallback={c.avatar}
                        bg={c.themeColor || c.gradient}
                        alt={c.name}
                        className="h-11 w-11 shrink-0 rounded-[14px] text-base ring-2 ring-white/30 shadow-md"
                      />
                      <div className="min-w-0">
                        <h3 className="truncate text-[16.5px] font-bold tracking-tight text-white">
                          {c.name}
                        </h3>
                        <div className="mt-0.5 flex items-center gap-2.5 text-[11.5px] text-white/80">
                          <span className="inline-flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" />
                            {t("brief_online_count", { count: Math.max(0, c.online) })}
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3 w-3 opacity-80" />
                            {t("brief_members_count", { count: c.members })}
                          </span>
                        </div>
                      </div>
                    </div>
                    <p className="line-clamp-2 text-[12px] leading-relaxed text-white/80">
                      {c.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. 发现同好 · 兴趣广场 */}
      {allDiscoverable.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[17px] font-bold tracking-tight text-[var(--e-ink)]">
              {t("hub_discover_more")}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCat("ALL")}
                className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium transition ${
                  selectedCat === "ALL"
                    ? "bg-[var(--e-ink)] text-[var(--e-bg)]"
                    : "bg-[var(--e-subtle)] text-[var(--e-ink2)] hover:bg-[var(--e-hover)]"
                }`}
              >
                {t("forum_filter_all")}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium transition ${
                    selectedCat === cat
                      ? "bg-[var(--e-ink)] text-[var(--e-bg)]"
                      : "bg-[var(--e-subtle)] text-[var(--e-ink2)] hover:bg-[var(--e-hover)]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {discoverable.map((c, idx) => (
              <div
                key={c.key}
                role="button"
                tabIndex={0}
                onClick={() => onEnterCosmos(c.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onEnterCosmos(c.key);
                  }
                }}
                style={{ animationDelay: `${Math.min(idx, 6) * 45}ms` }}
                className="misto-enter group relative flex h-[232px] cursor-pointer flex-col justify-between overflow-hidden rounded-[24px] p-5 text-left text-white shadow-[0_14px_36px_rgba(15,18,36,0.12)] transition duration-300 hover:-translate-y-1.5 hover:shadow-[0_22px_48px_rgba(15,18,36,0.2)]"
              >
                {/* 与「我的社群」完全一致的全幅海报背景 */}
                <div
                  className="absolute inset-0 transition duration-500 group-hover:scale-105"
                  style={{ background: c.gradient }}
                >
                  {c.bannerUrl && (
                    <img
                      src={c.bannerUrl}
                      alt={c.name}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
                <div className="absolute inset-0 bg-gradient-to-t from-black/78 via-black/28 to-black/10" />

                {/* 顶部角标 + 一键加入（点击卡片其余区域直接免加入访客预览） */}
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {c.cat && (
                      <span className="rounded-full bg-white/18 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-md">
                        {c.cat}
                      </span>
                    )}
                    <span className="rounded-full bg-black/30 px-2 py-0.5 text-[10.5px] font-medium text-white/90 backdrop-blur-md">
                      可预览
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleJoinAndEnter(c.key);
                    }}
                    className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-white/90 px-3 text-[12px] font-semibold text-[#14161f] shadow-sm backdrop-blur-md transition hover:bg-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t("hub_join_now")}</span>
                  </button>
                </div>

                {/* 底部海报信息区 */}
                <div className="relative z-10 space-y-2.5">
                  <div className="flex items-center gap-3">
                    <MistoAvatar
                      src={c.avatarUrl}
                      fallback={c.avatar}
                      bg={c.themeColor || c.gradient}
                      alt={c.name}
                      className="h-11 w-11 shrink-0 rounded-[14px] text-base ring-2 ring-white/30 shadow-md"
                    />
                    <div className="min-w-0">
                      <h3 className="truncate text-[16.5px] font-bold tracking-tight text-white">
                        {c.name}
                      </h3>
                      <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-white/80">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3 opacity-80" />
                          {t("brief_members_count", { count: c.members })}
                        </span>
                      </div>
                    </div>
                  </div>
                  <p className="line-clamp-2 text-[12px] leading-relaxed text-white/80">
                    {c.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
