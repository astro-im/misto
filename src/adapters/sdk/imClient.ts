/** @astro/sdk 窄契约配置读取、HTTPS 混合内容安全过滤与持久化会话检查。 */

export type ConnectionAvailability = "online" | "connecting" | "offline" | "unconfigured";

export interface NavSource {
  type: "http" | "ws";
  url: string;
}

export interface MistoSdkConfig {
  appId: string;
  clientSecret: string;
  environment: "test" | "prod";
  serverUrl?: string;
  allowInsecureTransport: boolean;
  navigation?: { sources: NavSource[] };
}

function splitUrls(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1";
}

/**
 * 在 HTTPS 页面下自动剔除非本机回环的明文 `http://` 与 `ws://` 导航源，
 * 从根源杜绝浏览器 Mixed Content 拦截报错（本机 `localhost` / `127.0.0.1` 联调不受影响）。
 */
export function filterNavUrlsForProtocol(
  urls: readonly string[],
  pageProtocol?: string,
): string[] {
  if (pageProtocol !== "https:") {
    return [...urls];
  }
  return urls.filter((raw) => {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "http:" || parsed.protocol === "ws:") {
        return isLoopbackHost(parsed.hostname);
      }
      return true;
    } catch {
      return false;
    }
  });
}

/** 清理本机缓存中指向跨国慢链路或明文源的历史导航胜出者，使同域直连源能立即参与首轮竞速。 */
function evictStaleNavWinnersIfNeeded(pageHost?: string): void {
  if (typeof localStorage === "undefined" || !pageHost) return;
  if (!pageHost.endsWith("codepixel.top")) return;
  try {
    const staleKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("astro:nav-dial:") || !key.includes(":winner:")) continue;
      const val = localStorage.getItem(key) ?? "";
      if (val.includes("astro-talk.org") || val.includes("http://") || val.includes("ws://")) {
        staleKeys.push(key);
      }
    }
    for (const k of staleKeys) {
      localStorage.removeItem(k);
    }
  } catch {
    /* 忽略受限存储环境 */
  }
}

export function readSdkConfig(): MistoSdkConfig {
  const pageProtocol =
    typeof window !== "undefined" ? window.location?.protocol : undefined;
  const pageHost =
    typeof window !== "undefined" ? window.location?.hostname : undefined;

  evictStaleNavWinnersIfNeeded(pageHost);

  const httpUrls = filterNavUrlsForProtocol(
    splitUrls(process.env.NEXT_PUBLIC_IM_NAV_HTTP_URLS),
    pageProtocol,
  );
  const wsUrls = filterNavUrlsForProtocol(
    splitUrls(process.env.NEXT_PUBLIC_IM_NAV_WS_URLS),
    pageProtocol,
  );
  const sources: NavSource[] = [
    ...httpUrls.map((url) => ({ type: "http" as const, url })),
    ...wsUrls.map((url) => ({ type: "ws" as const, url })),
  ];
  const rawServerUrl = process.env.NEXT_PUBLIC_IM_SERVER_URL?.trim() || undefined;
  const serverUrl = rawServerUrl
    ? filterNavUrlsForProtocol([rawServerUrl], pageProtocol)[0]
    : undefined;
  const hasInsecureUrl = [...httpUrls, ...wsUrls, serverUrl ?? ""].some(
    (u) => u.startsWith("http://") || u.startsWith("ws://"),
  );

  return {
    appId: process.env.NEXT_PUBLIC_IM_APP_ID?.trim() ?? "",
    clientSecret: process.env.NEXT_PUBLIC_IM_CLIENT_SECRET?.trim() ?? "",
    environment: process.env.NEXT_PUBLIC_ASTRO_ENVIRONMENT === "prod" ? "prod" : "test",
    serverUrl,
    allowInsecureTransport:
      pageProtocol !== "https:" &&
      (process.env.NEXT_PUBLIC_IM_ALLOW_INSECURE_TRANSPORT === "true" || hasInsecureUrl),
    navigation: sources.length > 0 ? { sources } : undefined,
  };
}

export function isSdkConfigured(cfg: MistoSdkConfig = readSdkConfig()): boolean {
  const hasEndpoint = Boolean(cfg.serverUrl || (cfg.navigation?.sources.length ?? 0) > 0);
  return Boolean(cfg.appId && cfg.clientSecret && hasEndpoint);
}

/** 读取 @astro/sdk 写入 localStorage 的本机会话标识，用于刷新后自动恢复。 */
export function readPersistedUserId(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const userId = localStorage.getItem("im_user_id")?.trim();
    if (!userId) return null;
    if (!localStorage.getItem("im_token") && !localStorage.getItem("im_refresh_token")) {
      return null;
    }
    return userId;
  } catch {
    return null;
  }
}

interface PromotableLoginResult {
  token?: string;
  refreshToken?: string;
  refreshExpiresAt?: number;
  refreshExpiresIn?: number;
  [key: string]: unknown;
}

interface PromotableUserService {
  smartLogin: (...args: unknown[]) => Promise<PromotableLoginResult>;
  authWithToken: (token: string, requestOptions?: unknown) => Promise<PromotableLoginResult>;
  login?: (...args: unknown[]) => Promise<PromotableLoginResult>;
  currentRefreshToken?: string | null;
}

const patchedUserServices = new WeakSet<object>();

/**
 * 兜底修复 @astro/sdk `smartLogin()` 在 access token 过期后仅走 `USER/refreshToken`、
 * 未补发 `USER/auth` 导致 `im-cnn` 停留在 `SCRAM_AUTHENTICATED`（临时连接白名单）的缺陷：
 * - 一旦检测到本次 `smartLogin()` 未经过成功的 `authWithToken` / `login`（即走了 `refreshToken` 分支），
 *   立即用刷新得到的 `token` 调用一次 `authWithToken(token)`，把连接提升为 `FULLY_AUTHENTICATED` 正式连接；
 * - 同时覆盖冷启动恢复与断线重连（`resumeSessionAfterReconnect -> this.smartLogin()`），并保留 `refreshToken` 内存态。
 */
export function ensureSmartLoginPromotesConnection<T>(client: T): T {
  const candidate = client as { user?: PromotableUserService } | null;
  const userSvc = candidate?.user;
  if (
    !userSvc ||
    typeof userSvc !== "object" ||
    typeof userSvc.smartLogin !== "function" ||
    typeof userSvc.authWithToken !== "function" ||
    patchedUserServices.has(userSvc)
  ) {
    return client;
  }

  patchedUserServices.add(userSvc);

  const activeFrames = new Set<{ promoted: boolean }>();
  const origAuthWithToken = userSvc.authWithToken.bind(userSvc);
  const origSmartLogin = userSvc.smartLogin.bind(userSvc);
  const origLogin = typeof userSvc.login === "function" ? userSvc.login.bind(userSvc) : null;

  userSvc.authWithToken = async (token: string, requestOptions?: unknown) => {
    const res =
      requestOptions !== undefined
        ? await origAuthWithToken(token, requestOptions)
        : await origAuthWithToken(token);
    for (const frame of activeFrames) {
      frame.promoted = true;
    }
    return res;
  };

  if (origLogin) {
    userSvc.login = async (...args: unknown[]) => {
      const res = await origLogin(...args);
      for (const frame of activeFrames) {
        frame.promoted = true;
      }
      return res;
    };
  }

  userSvc.smartLogin = async (...args: unknown[]) => {
    const frame = { promoted: false };
    activeFrames.add(frame);
    let res: PromotableLoginResult;
    try {
      res = await origSmartLogin(...args);
    } finally {
      activeFrames.delete(frame);
    }

    if (!frame.promoted && res && typeof res.token === "string" && res.token.length > 0) {
      const promoted = await origAuthWithToken(res.token);
      let persistedRefresh: string | undefined;
      if (typeof localStorage !== "undefined") {
        try {
          persistedRefresh = localStorage.getItem("im_refresh_token") || undefined;
        } catch {
          /* 忽略受限存储环境 */
        }
      }
      const mergedRefreshToken = promoted.refreshToken || res.refreshToken || persistedRefresh || "";
      if (mergedRefreshToken && !userSvc.currentRefreshToken) {
        userSvc.currentRefreshToken = mergedRefreshToken;
      }
      return {
        ...res,
        ...promoted,
        refreshToken: mergedRefreshToken,
        refreshExpiresAt: promoted.refreshExpiresAt ?? res.refreshExpiresAt,
        refreshExpiresIn: promoted.refreshExpiresIn ?? res.refreshExpiresIn,
      };
    }

    return res;
  };

  return client;
}
