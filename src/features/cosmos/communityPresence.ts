/** 社群成员在线状态映射、分组与 L2 成员变更（CMTY/s_memberChanged）防抖校准工具。 */
import type { IMClient } from "@astro/sdk/browser";
import type { CosmosMember, PersonaRole } from "@/features/cosmos/model/mistoStore";

export type RawCommunityMemberRow = Awaited<
  ReturnType<IMClient["cmty"]["listMembers"]>
>["members"][number];

export interface ResolvedMemberProfileLite {
  nickname: string;
  avatar?: string;
}

const AVATAR_PALETTE = ["#5B5BF0", "#FB7185", "#F59E0B", "#0EA5E9", "#10B981", "#8B5CF6"];

function colorFromUserId(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

function normalizeBuiltInRoleCode(code?: string): PersonaRole {
  if (!code) return "member";
  const lower = code.toLowerCase();
  if (lower.includes("owner")) return "owner";
  if (lower.includes("admin")) return "admin";
  return "member";
}

function isRealMemberNickname(name: string | undefined | null, userId: string): name is string {
  const trimmed = name?.trim();
  return Boolean(trimmed && trimmed !== userId);
}

/**
 * 将 SDK `CmtyMember` 行与批量用户公开资料合并为 `CosmosMember`。
 * 在线状态仅采信 `cmty.listMembers` / `cmty.getMember` 回填的 `isOnline`（严禁混入好友 CONTACT 在线态）。
 */
export function mapCmtyMemberToCosmosMember(
  m: RawCommunityMemberRow,
  resolved?: ResolvedMemberProfileLite,
): CosmosMember {
  const liveName = isRealMemberNickname(resolved?.nickname, m.userId)
    ? resolved.nickname.trim()
    : "";
  const memberName = isRealMemberNickname(m.nickname, m.userId) ? m.nickname.trim() : "";
  const name = liveName || memberName || m.userId;

  const roleList = m.roles ?? [];
  const ownerRole = roleList.find((r) => r.code === "cmty_owner");
  const customRole = roleList.find(
    (r) => r.code !== "cmty_member" && r.code !== "cmty_admin" && r.code !== "cmty_owner",
  );
  const adminRole = roleList.find((r) => r.code === "cmty_admin");
  const picked = ownerRole || customRole || adminRole || roleList[0];
  const rawCode =
    picked?.code ||
    m.roleCodes?.[m.roleCodes.length - 1] ||
    (m.role === 2 ? "cmty_owner" : m.role === 1 ? "cmty_admin" : "cmty_member");
  const isBuiltIn =
    rawCode === "cmty_owner" || rawCode === "cmty_admin" || rawCode === "cmty_member";

  return {
    id: m.userId,
    name,
    avatar: Array.from(name.trim())[0] || "M",
    avatarUrl: resolved?.avatar || m.avatar,
    color: colorFromUserId(m.userId),
    roleCode: isBuiltIn ? normalizeBuiltInRoleCode(rawCode) : rawCode,
    roleName: picked?.name || undefined,
    online: typeof m.isOnline === "boolean" ? m.isOnline : undefined,
  };
}

/** 按社群在线态将成员拆分为在线与离线两组，保持服务端 `onlineFirst` 返回的组内顺序。 */
export function partitionMembersByPresence<T extends { online?: boolean }>(
  members: readonly T[],
): { online: T[]; offline: T[] } {
  const online: T[] = [];
  const offline: T[] = [];
  for (const item of members) {
    if (item.online === true) {
      online.push(item);
    } else {
      offline.push(item);
    }
  }
  return { online, offline };
}

/**
 * 针对 `CMTY/s_memberChanged` 的 ~1s 防抖调度器：
 * 同一 `communityId` 在窗口内的连续变更合并为一次刷新；切走社群或卸载时立即清理在途定时器。
 */
export function createCommunityMemberChangeDebouncer(delayMs = 1000) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  return {
    schedule(communityId: string, task: () => void) {
      const id = communityId.trim();
      if (!id) return;
      if (timers.has(id)) return;
      const handle = setTimeout(() => {
        timers.delete(id);
        task();
      }, delayMs);
      timers.set(id, handle);
    },
    cancel(communityId: string) {
      const id = communityId.trim();
      const handle = timers.get(id);
      if (handle !== undefined) {
        clearTimeout(handle);
        timers.delete(id);
      }
    },
    cancelAll() {
      for (const handle of timers.values()) {
        clearTimeout(handle);
      }
      timers.clear();
    },
  };
}
