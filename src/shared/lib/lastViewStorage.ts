/** 用户维度的主壳浏览位置持久化与刷新恢复策略（主页 / 社群 / 页签 / 频道）。 */

export type PersistedSpaceTab = "brief" | "channel" | "forum" | "voice";

export interface PersistedShellView {
  /** 刷新前是否停留在主页（社群大厅） */
  hubOpen: boolean;
  /** 最近停留或选中的社群 ID */
  cosmosKey: string;
  /** 最近停留的顶部页签 */
  spaceTab: PersistedSpaceTab;
  /** 最近停留的频道 ID */
  channelId: string;
}

export interface InitialShellViewInput {
  cosmos: ReadonlyArray<{ key: string; joined: boolean }>;
  persisted: PersistedShellView | null;
  deepLinkCosmosKey?: string;
  enablePublicVoice?: boolean;
}

export interface ResolvedShellView {
  coldStart: boolean;
  hubOpen: boolean;
  cosmosKey: string;
  spaceTab: PersistedSpaceTab;
  channelId: string;
}

const LAST_VIEW_STORAGE_PREFIX = "misto.last_view.v1.";

function isValidSpaceTab(value: unknown, enablePublicVoice = true): value is PersistedSpaceTab {
  if (value === "brief" || value === "channel" || value === "forum") return true;
  if (value === "voice") return enablePublicVoice;
  return false;
}

export function normalizeSpaceTab(
  value: unknown,
  enablePublicVoice = true,
): PersistedSpaceTab {
  return isValidSpaceTab(value, enablePublicVoice) ? value : "channel";
}

export function readLastShellView(
  userId: string,
  storage?: Pick<Storage, "getItem"> | null,
): PersistedShellView | null {
  const cleanUserId = userId.trim();
  if (!cleanUserId) return null;
  const targetStorage =
    storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
  if (!targetStorage) return null;
  try {
    const raw = targetStorage.getItem(`${LAST_VIEW_STORAGE_PREFIX}${cleanUserId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Record<keyof PersistedShellView, unknown>>;
    if (!parsed || typeof parsed !== "object" || typeof parsed.hubOpen !== "boolean") {
      return null;
    }
    return {
      hubOpen: parsed.hubOpen,
      cosmosKey: typeof parsed.cosmosKey === "string" ? parsed.cosmosKey.trim() : "",
      spaceTab: normalizeSpaceTab(parsed.spaceTab, true),
      channelId: typeof parsed.channelId === "string" ? parsed.channelId.trim() : "",
    };
  } catch {
    return null;
  }
}

export function writeLastShellView(
  userId: string,
  view: PersistedShellView,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const cleanUserId = userId.trim();
  if (!cleanUserId) return;
  const targetStorage =
    storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
  if (!targetStorage) return;
  try {
    const normalized: PersistedShellView = {
      hubOpen: Boolean(view.hubOpen),
      cosmosKey: view.cosmosKey.trim(),
      spaceTab: normalizeSpaceTab(view.spaceTab, true),
      channelId: view.channelId.trim(),
    };
    targetStorage.setItem(
      `${LAST_VIEW_STORAGE_PREFIX}${cleanUserId}`,
      JSON.stringify(normalized),
    );
  } catch {
    /* 忽略隐私模式或配额异常 */
  }
}

export function clearLastShellView(
  userId: string,
  storage?: Pick<Storage, "removeItem"> | null,
): void {
  const cleanUserId = userId.trim();
  if (!cleanUserId) return;
  const targetStorage =
    storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
  if (!targetStorage) return;
  try {
    targetStorage.removeItem(`${LAST_VIEW_STORAGE_PREFIX}${cleanUserId}`);
  } catch {
    /* 忽略存储访问异常 */
  }
}

/**
 * 根据服务端同步的社群列表、URL 深链参数与本地持久化记录，决定首屏/刷新后落到的视图：
 * 1. URL `?cosmos=<id>` 深链最高优先，直达对应社群频道页；
 * 2. 0 个已加入社群时进入冷启动页；
 * 3. 无本地记录（首次登录）默认进入主页（社群大厅）；
 * 4. 有本地记录时按刷新前位置恢复（主页留主页，社群内留该社群；若原社群已不存在/已退出则回落主页）。
 */
export function resolveInitialShellView({
  cosmos,
  persisted,
  deepLinkCosmosKey,
  enablePublicVoice = true,
}: InitialShellViewInput): ResolvedShellView {
  const cleanDeepLink = deepLinkCosmosKey?.trim() || "";
  if (cleanDeepLink) {
    const deepTarget = cosmos.find((c) => c.key === cleanDeepLink);
    if (deepTarget) {
      return {
        coldStart: false,
        hubOpen: false,
        cosmosKey: deepTarget.key,
        spaceTab: "channel",
        channelId: "",
      };
    }
  }

  const joinedList = cosmos.filter((c) => c.joined);
  if (joinedList.length === 0) {
    return {
      coldStart: true,
      hubOpen: false,
      cosmosKey: "",
      spaceTab: "channel",
      channelId: "",
    };
  }

  if (!persisted) {
    return {
      coldStart: false,
      hubOpen: true,
      cosmosKey: "",
      spaceTab: "channel",
      channelId: "",
    };
  }

  const tab = normalizeSpaceTab(persisted.spaceTab, enablePublicVoice);

  if (persisted.hubOpen) {
    const joinedMatch = persisted.cosmosKey
      ? joinedList.find((c) => c.key === persisted.cosmosKey)
      : undefined;
    return {
      coldStart: false,
      hubOpen: true,
      cosmosKey: joinedMatch ? joinedMatch.key : "",
      spaceTab: tab,
      channelId: joinedMatch ? persisted.channelId : "",
    };
  }

  const activeMatch = persisted.cosmosKey
    ? cosmos.find((c) => c.key === persisted.cosmosKey)
    : undefined;
  if (activeMatch) {
    return {
      coldStart: false,
      hubOpen: false,
      cosmosKey: activeMatch.key,
      spaceTab: tab,
      channelId: persisted.channelId,
    };
  }

  return {
    coldStart: false,
    hubOpen: true,
    cosmosKey: "",
    spaceTab: "channel",
    channelId: "",
  };
}
