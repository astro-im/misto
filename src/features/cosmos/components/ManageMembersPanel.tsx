"use client";
/** 万人社群级成员管理面板：服务端关键词搜索、状态筛选、分页跳页、角色分配与防误触处罚弹窗。 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  UserMinus,
  Users,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { resolveUserProfiles, type ResolvedUserProfile } from "@/adapters/sdk/mistoSdkSync";
import { createCommunityMemberChangeDebouncer } from "@/features/cosmos/communityPresence";
import { resolveCommunityRoleName, type CosmosRole } from "@/features/cosmos/permissions";
import { cosmosMembersAtom, toastAtom } from "@/features/cosmos/model/mistoStore";

type SdkClient = NonNullable<ReturnType<typeof useMistoSdk>["client"]>;
type CmtyMemberRow = Awaited<ReturnType<SdkClient["cmty"]["listMembers"]>>["members"][number];

const PAGE_SIZE = 20;

const AVATAR_PALETTE = [
  "#5B5BF0",
  "#10B981",
  "#0EA5E9",
  "#8B5CF6",
  "#F59E0B",
  "#EC4899",
  "#14B8A6",
  "#6366F1",
];

function colorForId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length] ?? "#5B5BF0";
}

function formatDateShort(ts?: number): string | null {
  if (!ts || ts <= 0) return null;
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}

function resolveMemberRoleCode(
  m: CmtyMemberRow,
  roles: CosmosRole[],
  ownerId?: string,
): string {
  const candidates = [
    ...(m.roleCodes ?? []),
    ...(m.roles ?? []).map((r) => r.code),
  ];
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
  // 优先匹配非默认普通成员的最高优先级自定义角色（避免被数组第一项 cmty_member 抢先截断）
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

interface ManageMembersPanelProps {
  communityId: string;
  ownerId?: string;
  isOwner: boolean;
  roles: CosmosRole[];
  canManageRoles: boolean;
  canModerate: boolean;
}

type MemberActionModal =
  | { kind: "mute"; userId: string; name: string }
  | { kind: "kick"; userId: string; name: string }
  | { kind: "ban"; userId: string; name: string };

const MUTE_DURATIONS: { value: string; label: string; seconds?: number }[] = [
  { value: "10m", label: "10 分钟", seconds: 600 },
  { value: "1h", label: "1 小时", seconds: 3600 },
  { value: "24h", label: "24 小时", seconds: 86400 },
  { value: "7d", label: "7 天", seconds: 7 * 86400 },
  { value: "forever", label: "永久禁言" },
];

const BAN_DURATIONS: { value: string; label: string; seconds?: number }[] = [
  { value: "forever", label: "永久封禁" },
  { value: "24h", label: "24 小时", seconds: 86400 },
  { value: "7d", label: "7 天", seconds: 7 * 86400 },
  { value: "30d", label: "30 天", seconds: 30 * 86400 },
];

export function ManageMembersPanel({
  communityId,
  ownerId,
  isOwner,
  roles,
  canManageRoles,
  canModerate,
}: ManageMembersPanelProps) {
  const { client, user } = useMistoSdk();
  const [cachedMembers, setCachedMembers] = useAtom(cosmosMembersAtom);
  const setToast = useSetAtom(toastAtom);

  const [keywordInput, setKeywordInput] = useState("");
  const [debouncedKeyword, setDebouncedKeyword] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "online" | "offline" | "muted">("all");
  const [page, setPage] = useState(1);
  const [jumpInput, setJumpInput] = useState("");

  const [rows, setRows] = useState<CmtyMemberRow[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, ResolvedUserProfile>>(new Map());
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  const [actionModal, setActionModal] = useState<MemberActionModal | null>(null);
  const [muteDuration, setMuteDuration] = useState("1h");
  const [banDuration, setBanDuration] = useState("forever");
  const [banReason, setBanReason] = useState("违反社群规范");
  const [banDeleteRecent, setBanDeleteRecent] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  // 搜索词 300ms 防抖，自动回到第 1 页
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedKeyword(keywordInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [keywordInput]);

  const fetchMembers = useCallback(async () => {
    if (!communityId) return;
    if (!client) {
      // 无 SDK 时退回本地缓存分页
      const q = debouncedKeyword.toLowerCase();
      const filtered = cachedMembers.filter((m) => {
        if (filterMode === "online" && !m.online) return false;
        if (filterMode === "offline" && m.online) return false;
        return q ? m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) : true;
      });
      const start = (page - 1) * PAGE_SIZE;
      setTotal(filtered.length);
      setRows(
        filtered.slice(start, start + PAGE_SIZE).map((m) => ({
          userId: m.id,
          nickname: m.name,
          role: m.roleCode === "owner" ? 2 : m.roleCode === "admin" ? 1 : 0,
          roleCodes: [m.roleCode],
          isOnline: m.online,
        })),
      );
      return;
    }

    setLoading(true);
    try {
      const res = await client.cmty.listMembers({
        communityId,
        keyword: debouncedKeyword || undefined,
        isOnline: filterMode === "online" ? true : filterMode === "offline" ? false : undefined,
        isMuted: filterMode === "muted" ? true : undefined,
        sortBy: "onlineFirst",
        page,
        pageSize: PAGE_SIZE,
      });
      const list = res.members ?? [];
      setRows(list);
      setTotal(res.total ?? list.length);
      const profiles = await resolveUserProfiles(
        client,
        list.map((item) => item.userId),
      );
      setProfileMap(profiles);
    } catch (err) {
      setToast(err instanceof Error ? `拉取成员列表失败：${err.message}` : "拉取成员列表失败");
    } finally {
      setLoading(false);
    }
  }, [cachedMembers, client, communityId, debouncedKeyword, filterMode, page, setToast]);

  useEffect(() => {
    void fetchMembers();
  }, [fetchMembers]);

  useEffect(() => {
    if (!client || !communityId) return;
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
  }, [client, communityId, fetchMembers]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(total, page * PAGE_SIZE);

  const assignableRoles = useMemo(
    () => roles.filter((r) => r.code !== "owner"),
    [roles],
  );

  async function handleAssignRole(member: CmtyMemberRow, nextCode: string) {
    const nextRoleObj = roles.find((r) => r.code === nextCode);
    const serverRoleCode = nextRoleObj?.serverCode || nextCode;
    const displayName = member.nickname?.trim() || member.userId;
    if (client) {
      try {
        await client.cmty.assignRole(communityId, member.userId, serverRoleCode);
      } catch (err) {
        setToast(err instanceof Error ? `分配角色失败：${err.message}` : "分配角色失败");
        return;
      }
    }
    setRows((prev) =>
      prev.map((item) =>
        item.userId === member.userId
          ? { ...item, roleCodes: [nextCode], roles: [{ code: nextCode, name: nextRoleObj?.name, channelIds: [] }] }
          : item,
      ),
    );
    setCachedMembers((prev) =>
      prev.map((item) =>
        item.id === member.userId
          ? { ...item, roleCode: nextCode, roleName: nextRoleObj?.name }
          : item,
      ),
    );
    setToast(`已将 ${displayName} 设为「${nextRoleObj?.name ?? nextCode}」`);
  }

  async function handleUnmute(member: CmtyMemberRow) {
    const displayName = member.nickname?.trim() || member.userId;
    if (client) {
      try {
        await client.cmty.mute(communityId, member.userId, false);
      } catch (err) {
        setToast(err instanceof Error ? `解除禁言失败：${err.message}` : "解除禁言失败");
        return;
      }
    }
    setToast(`已解除 ${displayName} 禁言`);
    void fetchMembers();
  }

  async function confirmMemberAction() {
    if (!actionModal) return;
    setSubmittingAction(true);
    try {
      if (actionModal.kind === "mute") {
        const dur = MUTE_DURATIONS.find((d) => d.value === muteDuration);
        const muteUntil = dur?.seconds ? Math.floor(Date.now() / 1000) + dur.seconds : undefined;
        if (client) {
          await client.cmty.mute(communityId, actionModal.userId, true, muteUntil);
        }
        setToast(`已禁言 ${actionModal.name}（${dur?.label ?? "已生效"}）`);
      } else if (actionModal.kind === "kick") {
        if (client) {
          await client.cmty.kick(communityId, actionModal.userId);
        }
        setCachedMembers((prev) => prev.filter((m) => m.id !== actionModal.userId));
        setToast(`已将 ${actionModal.name} 移出社群`);
      } else if (actionModal.kind === "ban") {
        const dur = BAN_DURATIONS.find((d) => d.value === banDuration);
        const banUntil = dur?.seconds ? Math.floor(Date.now() / 1000) + dur.seconds : undefined;
        if (client) {
          await client.cmty.ban(
            communityId,
            actionModal.userId,
            true,
            banUntil,
            banReason.trim() || "管理员封禁",
            banDeleteRecent,
          );
        }
        setCachedMembers((prev) => prev.filter((m) => m.id !== actionModal.userId));
        setToast(`已封禁 ${actionModal.name}`);
      }
      setActionModal(null);
      void fetchMembers();
    } catch (err) {
      setToast(err instanceof Error ? `操作失败：${err.message}` : "操作失败");
    } finally {
      setSubmittingAction(false);
    }
  }

  function handleJumpPage() {
    const parsed = Number.parseInt(jumpInput.trim(), 10);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.max(1, Math.min(totalPages, parsed));
    setPage(clamped);
    setJumpInput("");
  }

  return (
    <div className="space-y-4">
      {/* 顶部搜索与筛选工具栏（服务端检索，支持万人社群与窄屏自适应） */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="relative min-w-0 w-full sm:min-w-[200px] sm:flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--e-text-3)]" />
          <input
            value={keywordInput}
            onChange={(e) => setKeywordInput(e.target.value)}
            placeholder="搜索成员昵称或用户 ID（服务端检索）…"
            className="h-9 w-full rounded-[10px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] pr-8 pl-8.5 text-[12.5px] text-[var(--e-text)] placeholder:text-[var(--e-text-3)] focus:border-[var(--e-accent)] focus:outline-none"
          />
          {keywordInput && (
            <button
              type="button"
              onClick={() => setKeywordInput("")}
              aria-label="清空搜索"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-[var(--e-text-3)] hover:text-[var(--e-text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl
            value={filterMode}
            onChange={(v) => {
              setFilterMode(v);
              setPage(1);
            }}
            options={[
              { value: "all", label: "全部" },
              { value: "online", label: "在线" },
              { value: "offline", label: "离线" },
              { value: "muted", label: "已禁言" },
            ]}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void fetchMembers()}
            disabled={loading}
            aria-label="刷新成员列表"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* 统计提示条 */}
      <div className="flex items-center justify-between text-[12px] text-[var(--e-text-3)]">
        <span className="inline-flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5 text-[var(--e-accent)]" />
          共 <strong className="font-semibold text-[var(--e-text)]">{total.toLocaleString()}</strong>{" "}
          位成员
          {debouncedKeyword && (
            <span>
              · 匹配「<span className="text-[var(--e-text-2)]">{debouncedKeyword}</span>」
            </span>
          )}
        </span>
        <span>
          {total > 0 ? `第 ${rangeStart.toLocaleString()}–${rangeEnd.toLocaleString()} 位` : "0 位"}
        </span>
      </div>

      {/* 成员卡片列表（宽屏紧凑行 / 手机端上下分层，零挤压错行） */}
      <div className="space-y-2">
        {loading && rows.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-8 text-center text-[12.5px] text-[var(--e-text-3)]">
            正在加载成员列表…
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-8 text-center text-[12.5px] text-[var(--e-text-3)]">
            {debouncedKeyword ? "未找到匹配的成员，请尝试更换昵称或完整用户 ID" : "暂无成员数据"}
          </div>
        ) : (
          rows.map((m) => {
            const resolved = profileMap.get(m.userId);
            const liveName =
              resolved?.nickname?.trim() && resolved.nickname.trim() !== m.userId
                ? resolved.nickname.trim()
                : "";
            const displayName = liveName || m.nickname?.trim() || m.userId;
            const avatarSrc = resolved?.avatar || m.avatar;
            const isOnline = m.isOnline === true;
            const roleCode = resolveMemberRoleCode(m, roles, ownerId);
            const isOwnerRow = roleCode === "owner";
            const isAdminRow = roleCode === "admin" || roleCode === "cmty_admin";
            const isSelfRow = Boolean(user?.userId && m.userId === user.userId);
            const matchedRole = roles.find((r) => r.code === roleCode || r.serverCode === roleCode);
            const roleName = resolveCommunityRoleName(roles, roleCode, matchedRole?.name);
            const joinedDate = formatDateShort(m.joinedAt);
            const muteUntilStr = formatDateShort(m.muteUntil);
            const canChangeThisRole =
              canManageRoles && !isOwnerRow && !isSelfRow && (!isAdminRow || isOwner);
            const canModerateThisMember =
              canModerate && !isOwnerRow && !isSelfRow && (!isAdminRow || isOwner);

            return (
              <div
                key={m.userId}
                className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-3 transition hover:border-[var(--e-border-strong)]"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <div className="relative shrink-0">
                      <MistoAvatar
                        src={avatarSrc}
                        fallback={displayName.slice(0, 1).toUpperCase()}
                        bg={colorForId(m.userId)}
                        alt={displayName}
                        className="h-9 w-9 rounded-full text-[12px]"
                      />
                      <span
                        title={isOnline ? "在线" : "离线"}
                        className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--e-surface-solid)] ${
                          isOnline ? "bg-[var(--e-online)]" : "bg-[var(--e-border-strong)]"
                        }`}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13px] font-semibold text-[var(--e-text)]">
                          {displayName}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                            isOnline
                              ? "bg-[var(--e-success-soft)] text-[var(--e-success)]"
                              : "bg-[var(--e-surface-soft)] text-[var(--e-text-3)]"
                          }`}
                        >
                          {isOnline ? "在线" : "离线"}
                        </span>
                        {m.isMuted && (
                          <span className="shrink-0 rounded-full bg-[rgba(217,119,6,0.12)] px-2 py-0.5 text-[10px] font-medium text-[#b45309]">
                            已禁言{muteUntilStr ? ` · 至 ${muteUntilStr}` : ""}
                          </span>
                        )}
                      </div>
                      {joinedDate && (
                        <div className="mt-0.5 text-[11px] text-[var(--e-text-3)]">
                          加入于 {joinedDate}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 角色选择/展示固定在右侧（社群主角色不可直接更换，仅支持在社群设置中转让） */}
                  <div className="shrink-0">
                    {canChangeThisRole ? (
                      <select
                        value={matchedRole?.code ?? "member"}
                        onChange={(e) => void handleAssignRole(m, e.target.value)}
                        className="h-8 max-w-[120px] rounded-[8px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-2 text-[12px] text-[var(--e-text)]"
                      >
                        {assignableRoles.map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span
                        title={isOwnerRow ? "社群主角色不可直接更换，请前往「社群设置」进行转让" : undefined}
                        className="inline-flex rounded-full bg-[var(--e-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--e-text-2)]"
                      >
                        {isOwnerRow ? `${roleName} · 仅可转让` : roleName}
                      </span>
                    )}
                  </div>
                </div>

                {/* 管理处罚操作栏（独立底栏，手机与桌面都清晰防误触） */}
                {canModerateThisMember && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-[var(--e-border-subtle)] pt-2">
                    {m.isMuted ? (
                      <Button variant="soft" size="sm" onClick={() => void handleUnmute(m)}>
                        <VolumeX className="h-3 w-3" />
                        <span>解禁</span>
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setMuteDuration("1h");
                          setActionModal({ kind: "mute", userId: m.userId, name: displayName });
                        }}
                      >
                        <VolumeX className="h-3 w-3" />
                        <span>禁言</span>
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setActionModal({ kind: "kick", userId: m.userId, name: displayName })
                      }
                    >
                      <UserMinus className="h-3 w-3" />
                      <span>踢出</span>
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        setBanDuration("forever");
                        setBanReason("违反社群规范");
                        setBanDeleteRecent(false);
                        setActionModal({ kind: "ban", userId: m.userId, name: displayName });
                      }}
                    >
                      <Ban className="h-3 w-3" />
                      <span>封禁</span>
                    </Button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 分页器（手机端单行简洁，桌面端支持快速跳页） */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] text-[var(--e-text-2)]">
          <div className="flex w-full items-center justify-between gap-1.5 sm:w-auto sm:justify-start">
            <Button
              variant="ghost"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              上一页
            </Button>
            <span className="px-2 tabular-nums text-[var(--e-text-3)]">
              第 <strong className="text-[var(--e-text)]">{page}</strong> / {totalPages} 页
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

          <div className="hidden items-center gap-1.5 sm:flex">
            <span className="text-[var(--e-text-3)]">跳至</span>
            <input
              type="number"
              min={1}
              max={totalPages}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleJumpPage();
              }}
              placeholder={String(page)}
              className="h-7 w-16 rounded-[7px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-2 text-center text-[12px] text-[var(--e-text)]"
            />
            <Button variant="soft" size="sm" onClick={handleJumpPage} disabled={!jumpInput.trim()}>
              跳转
            </Button>
          </div>
        </div>
      )}

      {/* 防误触处罚确认弹窗（禁言时长 / 踢出确认 / 封禁原因与清消息） */}
      <Dialog
        open={Boolean(actionModal)}
        onClose={() => !submittingAction && setActionModal(null)}
        title={
          actionModal?.kind === "mute"
            ? `禁言成员 · ${actionModal.name}`
            : actionModal?.kind === "kick"
              ? `移出社群 · ${actionModal.name}`
              : actionModal?.kind === "ban"
                ? `封禁成员 · ${actionModal.name}`
                : ""
        }
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              disabled={submittingAction}
              onClick={() => setActionModal(null)}
            >
              取消
            </Button>
            <Button
              variant={actionModal?.kind === "ban" ? "danger" : "primary"}
              disabled={submittingAction}
              onClick={() => void confirmMemberAction()}
            >
              {submittingAction
                ? "处理中…"
                : actionModal?.kind === "mute"
                  ? "确认禁言"
                  : actionModal?.kind === "kick"
                    ? "确认移出"
                    : "确认封禁"}
            </Button>
          </>
        }
      >
        {actionModal?.kind === "mute" && (
          <div className="space-y-3">
            <div className="text-[12.5px] text-[var(--e-text-2)]">选择禁言时长：</div>
            <div className="grid grid-cols-3 gap-2">
              {MUTE_DURATIONS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => setMuteDuration(d.value)}
                  className={`cursor-pointer rounded-[9px] border px-2.5 py-2 text-[12px] font-medium transition-colors ${
                    muteDuration === d.value
                      ? "border-[var(--e-accent)] bg-[var(--e-accent-soft)] text-[var(--e-accent)]"
                      : "border-[var(--e-border)] bg-[var(--e-surface-soft)] text-[var(--e-text-2)] hover:text-[var(--e-text)]"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {actionModal?.kind === "kick" && (
          <p className="text-[13px] leading-relaxed text-[var(--e-text-2)]">
            移出后对方将退出当前社群，若社群为开放加入或持有有效邀请码仍可重新加入。如需禁止再次加入，请使用「封禁」。
          </p>
        )}

        {actionModal?.kind === "ban" && (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-text-2)]">
                封禁时长
              </span>
              <div className="grid grid-cols-2 gap-2">
                {BAN_DURATIONS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setBanDuration(d.value)}
                    className={`cursor-pointer rounded-[9px] border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                      banDuration === d.value
                        ? "border-[var(--e-danger)] bg-[var(--e-danger-soft)] text-[var(--e-danger)]"
                        : "border-[var(--e-border)] bg-[var(--e-surface-soft)] text-[var(--e-text-2)]"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-text-2)]">
                封禁原因
              </span>
              <input
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                placeholder="例如：刷屏广告 / 违规引流"
                className="h-9 w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3 text-[12.5px] text-[var(--e-text)]"
              />
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-[var(--e-text-2)]">
              <input
                type="checkbox"
                checked={banDeleteRecent}
                onChange={(e) => setBanDeleteRecent(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--e-danger)]"
              />
              <span>同时清理该成员近期发送的消息</span>
            </label>
          </div>
        )}
      </Dialog>
    </div>
  );
}
