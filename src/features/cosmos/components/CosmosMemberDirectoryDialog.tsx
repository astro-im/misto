"use client";
/** 社群成员列表弹窗（面向全体成员，支持万人社群服务端检索、角色视觉分级、加入时间与快捷私聊）。 */
import { useCallback, useEffect, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  MessageSquare,
  Search,
  Shield,
  Users,
  X,
} from "lucide-react";
import { Dialog } from "@/shared/ui/Dialog";
import { Button } from "@/shared/ui/Button";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import {
  pickAvatarColor,
  resolveUserProfiles,
  type ResolvedUserProfile,
} from "@/adapters/sdk/mistoSdkSync";
import { createCommunityMemberChangeDebouncer } from "@/features/cosmos/communityPresence";
import { resolveCommunityRoleName, type CosmosRole } from "@/features/cosmos/permissions";
import { drawerAtom } from "@/shared/state/appAtoms";
import {
  activeDmPeerIdAtom,
  cosmosMembersAtom,
  dmPeersAtom,
  toastAtom,
} from "@/features/cosmos/model/mistoStore";

type SdkClient = NonNullable<ReturnType<typeof useMistoSdk>["client"]>;
type CmtyMemberRow = Awaited<ReturnType<SdkClient["cmty"]["listMembers"]>>["members"][number];

const PAGE_SIZE = 20;

function formatJoinedDate(ts?: number): string | null {
  if (!ts || ts <= 0) return null;
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}

function resolveRoleCode(
  m: CmtyMemberRow,
  roles: readonly CosmosRole[],
  ownerId?: string,
): string {
  const candidates = [...(m.roleCodes ?? []), ...(m.roles ?? []).map((r) => r.code)];
  if (
    (ownerId && m.userId === ownerId) ||
    m.role === 2 ||
    candidates.some((c) => c === "cmty_owner" || c === "owner")
  ) {
    return "owner";
  }
  if (m.role === 1 || candidates.some((c) => c === "cmty_admin" || c === "admin")) {
    return "admin";
  }
  const customMatches = candidates
    .filter((c) => c !== "cmty_member" && c !== "member")
    .map((code) => roles.find((r) => r.code === code || r.serverCode === code))
    .filter((r): r is CosmosRole => Boolean(r))
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  if (customMatches[0]) {
    return customMatches[0].code;
  }
  return "member";
}

function roleBadgeStyle(roleCode: string): string {
  if (roleCode === "owner") {
    return "bg-[rgba(245,158,11,0.14)] text-[#b45309] border border-[rgba(245,158,11,0.28)]";
  }
  if (roleCode === "admin") {
    return "bg-[var(--e-active)] text-[var(--e-accent)] border border-[var(--e-accent)]/20";
  }
  if (roleCode !== "member") {
    return "bg-[var(--e-ai-soft)] text-[var(--e-ai)] border border-[var(--e-ai-border)]";
  }
  return "bg-[var(--e-subtle)] text-[var(--e-muted)] border border-transparent";
}

interface CosmosMemberDirectoryDialogProps {
  open: boolean;
  onClose: () => void;
  communityId: string;
  communityName: string;
  ownerId?: string;
  roles: readonly CosmosRole[];
}

export function CosmosMemberDirectoryDialog({
  open,
  onClose,
  communityId,
  communityName,
  ownerId,
  roles,
}: CosmosMemberDirectoryDialogProps) {
  const { client, user } = useMistoSdk();
  const cachedMembers = useAtomValue(cosmosMembersAtom);
  const [peers, setPeers] = useAtom(dmPeersAtom);
  const setActiveDmPeerId = useSetAtom(activeDmPeerIdAtom);
  const setDrawer = useSetAtom(drawerAtom);
  const setToast = useSetAtom(toastAtom);

  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [onlineFilter, setOnlineFilter] = useState<"all" | "online" | "offline">("all");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<CmtyMemberRow[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, ResolvedUserProfile>>(new Map());
  const [total, setTotal] = useState(0);
  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setKeyword(keywordInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [keywordInput, open]);

  const fetchMembers = useCallback(async () => {
    if (!open || !communityId) return;
    if (!client) {
      const q = keyword.toLowerCase();
      const filtered = cachedMembers.filter((m) => {
        if (onlineFilter === "online" && !m.online) return false;
        if (onlineFilter === "offline" && m.online) return false;
        return q ? m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) : true;
      });
      const start = (page - 1) * PAGE_SIZE;
      setTotal(filtered.length);
      setOnlineCount(cachedMembers.filter((m) => m.online).length);
      setRows(
        filtered.slice(start, start + PAGE_SIZE).map((m) => ({
          userId: m.id,
          nickname: m.name,
          avatar: m.avatarUrl,
          role: m.roleCode === "owner" ? 2 : m.roleCode === "admin" ? 1 : 0,
          roleCodes: [m.roleCode],
          isOnline: m.online,
        })),
      );
      return;
    }

    setLoading(true);
    try {
      const [membersRes, countRes] = await Promise.allSettled([
        client.cmty.listMembers({
          communityId,
          keyword: keyword || undefined,
          isOnline: onlineFilter === "all" ? undefined : onlineFilter === "online",
          sortBy: "onlineFirst",
          page,
          pageSize: PAGE_SIZE,
        }),
        client.cmty.onlineCount(communityId),
      ]);
      if (countRes.status === "fulfilled" && typeof countRes.value?.onlineCount === "number") {
        setOnlineCount(Math.max(0, countRes.value.onlineCount));
      }
      if (membersRes.status === "fulfilled") {
        const list = membersRes.value.members ?? [];
        setRows(list);
        setTotal(membersRes.value.total ?? list.length);
        const profiles = await resolveUserProfiles(
          client,
          list.map((item) => item.userId),
        );
        setProfileMap(profiles);
      } else {
        setRows([]);
      }
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [cachedMembers, client, communityId, keyword, onlineFilter, open, page]);

  useEffect(() => {
    void fetchMembers();
  }, [fetchMembers]);

  // 弹窗打开期间监听 CMTY/s_memberChanged，按 ~1s 防抖刷新当前页成员快照；关闭时立即注销
  useEffect(() => {
    if (!open || !client || !communityId) return;
    const debouncer = createCommunityMemberChangeDebouncer(1000);
    const onMemberChanged = (event: { communityId?: string }) => {
      if (event?.communityId === communityId) {
        debouncer.schedule(communityId, () => {
          void fetchMembers();
        });
      }
    };
    client.cmty.on("member:changed", onMemberChanged);
    return () => {
      debouncer.cancelAll();
      client.cmty.off("member:changed", onMemberChanged);
    };
  }, [client, communityId, fetchMembers, open]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(total, page * PAGE_SIZE);

  function startDirectChat(m: CmtyMemberRow) {
    const resolved = profileMap.get(m.userId);
    const liveName =
      resolved?.nickname?.trim() && resolved.nickname.trim() !== m.userId
        ? resolved.nickname.trim()
        : "";
    const displayName = liveName || m.nickname?.trim() || m.userId;
    const avatarUrl = resolved?.avatar || m.avatar;
    const exists = peers.find((p) => p.id === m.userId);
    if (!exists) {
      setPeers((prev) => [
        {
          id: m.userId,
          conversationId: user ? [user.userId, m.userId].sort().join(":") : undefined,
          name: displayName,
          avatar: Array.from(displayName)[0]?.toUpperCase() || "M",
          avatarUrl,
          color: pickAvatarColor(m.userId),
          online: false,
          pinned: false,
          unread: 0,
          preview: "点击发起私聊",
          time: "刚刚",
          msgs: [],
        },
        ...prev,
      ]);
    }
    setActiveDmPeerId(m.userId);
    onClose();
    setDrawer("messages");
    setToast(`已打开与 ${displayName} 的私聊`);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${communityName} · 成员列表`}
      subtitle={
        onlineCount !== null
          ? `共 ${total.toLocaleString()} 位成员 · ${onlineCount.toLocaleString()} 人在线`
          : `共 ${total.toLocaleString()} 位成员`
      }
      size="lg"
      bodyClassName="p-0 overflow-hidden gap-0"
    >
      <div className="flex h-[min(74dvh,580px)] flex-col">
        {/* 顶部固定搜索条与计数 */}
        <div className="shrink-0 space-y-2.5 border-b border-[var(--e-border-subtle)] bg-[var(--e-surface-soft)]/60 px-4 py-3 sm:px-5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--e-muted)]" />
            <input
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              placeholder="搜索成员昵称或 ID…"
              className="h-9.5 w-full rounded-full border border-[var(--e-border)] bg-[var(--e-surface)] pr-9 pl-9 text-[13px] text-[var(--e-ink)] placeholder:text-[var(--e-muted)] focus:border-[var(--e-accent)] focus:outline-none"
            />
            {keywordInput && (
              <button
                type="button"
                onClick={() => setKeywordInput("")}
                aria-label="清空搜索"
                className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-[var(--e-muted)] hover:text-[var(--e-ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--e-muted)]">
            <SegmentedControl
              value={onlineFilter}
              onChange={(v) => {
                setOnlineFilter(v);
                setPage(1);
              }}
              options={[
                { value: "all", label: "全部" },
                { value: "online", label: onlineCount !== null ? `在线 (${onlineCount})` : "在线" },
                { value: "offline", label: "离线" },
              ]}
            />
            <div className="flex items-center gap-2">
              <span>
                {keyword ? `搜索「${keyword}」匹配 ${total.toLocaleString()} 人` : `共 ${total.toLocaleString()} 人`}
              </span>
              {total > 0 && (
                <span className="tabular-nums">
                  · 第 {rangeStart}–{rangeEnd} 位
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 独立滚动成员卡片列表 */}
        <div className="flex-1 overflow-y-auto px-3.5 py-3 sm:px-5">
          {loading && rows.length === 0 ? (
            <div className="space-y-2.5 py-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface)] px-3.5 py-3 animate-pulse"
                >
                  <div className="h-10 w-10 rounded-full bg-[var(--e-subtle)]" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3.5 w-28 rounded bg-[var(--e-subtle)]" />
                    <div className="h-2.5 w-40 rounded bg-[var(--e-subtle)]" />
                  </div>
                </div>
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center text-[13px] text-[var(--e-muted)]">
              <span className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--e-subtle)]">
                <Users className="h-5 w-5 opacity-60" />
              </span>
              <p className="font-medium text-[var(--e-ink2)]">
                {keyword ? "没有找到匹配的成员" : "暂无成员数据"}
              </p>
              {keyword && <p className="mt-1 text-[11.5px]">试试更换昵称或输入完整用户 ID</p>}
            </div>
          ) : (
            <div className="space-y-2">
              {rows.map((m) => {
                const resolved = profileMap.get(m.userId);
                const liveName =
                  resolved?.nickname?.trim() && resolved.nickname.trim() !== m.userId
                    ? resolved.nickname.trim()
                    : "";
                const displayName = liveName || m.nickname?.trim() || m.userId;
                const avatarSrc = resolved?.avatar || m.avatar;
                const isOnline = m.isOnline === true;
                const roleCode = resolveRoleCode(m, roles, ownerId);
                const roleLabel = resolveCommunityRoleName(roles, roleCode);
                const joinedDate = formatJoinedDate(m.joinedAt);
                const isSelf = user?.userId === m.userId;

                return (
                  <div
                    key={m.userId}
                    className="group flex items-center justify-between gap-3 rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface)] px-3.5 py-2.5 transition hover:border-[var(--e-accent)]/35 hover:shadow-[0_4px_14px_rgba(20,22,31,0.04)]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="relative shrink-0">
                        <MistoAvatar
                          src={avatarSrc}
                          fallback={Array.from(displayName)[0]?.toUpperCase() || "M"}
                          bg={pickAvatarColor(m.userId)}
                          alt={displayName}
                          className={`h-10 w-10 rounded-full text-[13px] ${
                            roleCode === "owner"
                              ? "ring-2 ring-[#f59e0b]/45 ring-offset-1 ring-offset-[var(--e-surface)]"
                              : roleCode === "admin"
                                ? "ring-2 ring-[var(--e-accent)]/35 ring-offset-1 ring-offset-[var(--e-surface)]"
                                : ""
                          }`}
                        />
                        <span
                          title={isOnline ? "在线" : "离线"}
                          className={`absolute right-0 bottom-0 h-3 w-3 rounded-full ring-2 ring-[var(--e-surface)] ${
                            isOnline ? "bg-[var(--e-online)]" : "bg-[var(--e-border-strong)]"
                          }`}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[13.5px] font-semibold text-[var(--e-ink)]">
                            {displayName}
                          </span>
                          {isSelf && (
                            <span className="rounded-full bg-[var(--e-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--e-muted)]">
                              我
                            </span>
                          )}
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${roleBadgeStyle(roleCode)}`}
                          >
                            {roleCode === "owner" && <Crown className="h-2.5 w-2.5" />}
                            {roleCode === "admin" && <Shield className="h-2.5 w-2.5" />}
                            <span>{roleLabel}</span>
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                              isOnline
                                ? "bg-[var(--e-success-soft)] text-[var(--e-success)]"
                                : "bg-[var(--e-subtle)] text-[var(--e-muted)]"
                            }`}
                          >
                            {isOnline ? "在线" : "离线"}
                          </span>
                        </div>
                        {joinedDate && (
                          <div className="mt-0.5 text-[11px] text-[var(--e-muted)]">
                            加入于 {joinedDate}
                          </div>
                        )}
                      </div>
                    </div>

                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => startDirectChat(m)}
                        aria-label={`与 ${displayName} 私聊`}
                        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-2.5 text-[11.5px] font-medium text-[var(--e-ink2)] transition hover:border-[var(--e-accent)]/50 hover:bg-[var(--e-active)] hover:text-[var(--e-accent)]"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">私聊</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部固定分页条 */}
        {totalPages > 1 && (
          <div className="flex shrink-0 items-center justify-between border-t border-[var(--e-border-subtle)] bg-[var(--e-surface-soft)]/70 px-4 py-2.5 text-[12px] sm:px-5">
            <Button
              variant="ghost"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              上一页
            </Button>
            <span className="tabular-nums text-[var(--e-muted)]">
              第 <strong className="text-[var(--e-ink)]">{page}</strong> / {totalPages} 页
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              下一页
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
