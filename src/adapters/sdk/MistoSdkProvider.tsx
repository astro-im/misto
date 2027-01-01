"use client";
/** Misto 全局 @astro/sdk 会话 Provider：匿名拉取后台登录配置、认证交接、刷新自动恢复与连接状态。 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ConnectionKickEvent, IMClient } from "@astro/sdk/browser";
import type { AuthClient } from "@astro/sdk/browser/auth";
import { describeKickReason } from "./deviceSessions";
import {
  ensureSmartLoginPromotesConnection,
  isSdkConfigured,
  readPersistedUserId,
  readSdkConfig,
  type ConnectionAvailability,
} from "./imClient";
import {
  mapClientAuthConfig,
  type AuthChannel,
  type ClientAuthConfig,
} from "./clientAuthConfig";
import { toAuthFailure } from "./authErrors";

export interface MistoUser {
  userId: string;
  nickname: string;
  avatar?: string;
  signature?: string;
  sex?: number;
  region?: string;
}

export interface RegisterChannelInput {
  method: AuthChannel;
  account?: string;
  contact?: string;
  password: string;
  code?: string;
  inviteCode?: string;
}

export interface LoginChannelInput {
  method: AuthChannel;
  account?: string;
  contact?: string;
  password: string;
  captchaAnswer?: string;
}

export interface MistoSdkContextValue {
  configured: boolean;
  availability: ConnectionAvailability;
  latencyMs: number | null;
  restoring: boolean;
  authConfig: ClientAuthConfig | null;
  authConfigLoading: boolean;
  user: MistoUser | null;
  client: IMClient | null;
  error: string | null;
  requestCaptcha: (scene: string, contact: string) => Promise<void>;
  requestImageCaptcha: (scene: string) => Promise<string>;
  loginWithChannel: (input: LoginChannelInput) => Promise<void>;
  registerWithChannel: (input: RegisterChannelInput) => Promise<void>;
  loginWithAccount: (account: string, password: string) => Promise<void>;
  registerWithAccount: (account: string, password: string) => Promise<void>;
  patchUserProfile: (patch: Partial<Omit<MistoUser, "userId">>) => void;
  logout: () => Promise<void>;
}

const MistoSdkContext = createContext<MistoSdkContextValue | null>(null);

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  if (typeof err === "string" && err.trim()) return err;
  return fallback;
}

export function MistoSdkProvider({ children }: { children: ReactNode }) {
  const config = useMemo(() => readSdkConfig(), []);
  const configured = useMemo(() => isSdkConfigured(config), [config]);

  const [availability, setAvailability] = useState<ConnectionAvailability>(
    configured ? "connecting" : "unconfigured",
  );
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(configured);
  const [authConfig, setAuthConfig] = useState<ClientAuthConfig | null>(null);
  const [authConfigLoading, setAuthConfigLoading] = useState(configured);
  const [user, setUser] = useState<MistoUser | null>(null);
  const [client, setClient] = useState<IMClient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authAttempt, setAuthAttempt] = useState(0);

  const clientRef = useRef<IMClient | null>(null);
  const authClientRef = useRef<AuthClient | null>(null);
  /** 匿名 AuthClient 的单飞 Promise：启动配置拉取与用户提前提交共用同一连接，避免重复实例化 */
  const authClientPromiseRef = useRef<Promise<AuthClient> | null>(null);
  const captchaIdRef = useRef<string>("");
  const unwatchRef = useRef<() => void>(() => {});
  /** 被踢下线的提示：匿名配置拉取结束后不要被 setError(null) 冲掉。 */
  const sessionNoticeRef = useRef<string | null>(null);

  const bindImClient = useCallback((im: IMClient, fallbackUserId: string) => {
    unwatchRef.current();
    clientRef.current?.dispose();
    im.on("error", () => {});
    clientRef.current = im;
    setClient(im);

    const stopWatch = im.connection.watch((snapshot) => {
      const mapped: ConnectionAvailability =
        snapshot.availability === "online"
          ? "online"
          : snapshot.availability === "connecting" || snapshot.availability === "reconnecting"
            ? "connecting"
            : "offline";
      setAvailability(mapped);
      const hb = snapshot.stats.heartbeat;
      setLatencyMs(
        snapshot.availability === "online" &&
          hb.receivedCount > 0 &&
          Number.isFinite(hb.avgResponseTime)
          ? Math.round(hb.avgResponseTime)
          : null,
      );
    });
    unwatchRef.current = stopWatch;

    // 被其他设备移除 / 设备数超限：SDK 已断开连接，清本地会话并把原因带回登录页
    const onKicked = (event: ConnectionKickEvent) => {
      if (clientRef.current !== im) return;
      clientRef.current = null;
      unwatchRef.current = () => {};
      stopWatch();
      im.off("connection:kicked", onKicked);

      const notice = describeKickReason(event);
      sessionNoticeRef.current = notice;
      setClient(null);
      setUser(null);
      setLatencyMs(null);
      setAvailability("offline");
      setError(notice);
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("im_token");
        localStorage.removeItem("im_refresh_token");
        localStorage.removeItem("im_user_id");
      }
      // 先清会话再销毁，避免新客户端抢同一个本地库；销毁推迟到异步清理之后
      void (async () => {
        try {
          await im.user.clearLocalSession();
        } catch {
          /* 本地会话已失效时清理可能失败，不影响回登录页 */
        }
        try {
          im.dispose();
        } catch {
          /* 服务端已断开，销毁失败不阻塞登录页 */
        }
      })();
      setAuthAttempt((n) => n + 1);
    };
    im.on("connection:kicked", onKicked);

    const current = im.user.getCurrentUser();
    const uid = current?.userId || fallbackUserId;
    setUser({
      userId: uid,
      nickname: current?.nickname?.trim() || uid,
      avatar: current?.avatar || undefined,
      signature: current?.signature ?? undefined,
      sex: typeof current?.sex === "number" ? current.sex : undefined,
      region: current?.region ?? undefined,
    });

    const unsubProfileChanged = im.user.on("profileChanged", (event) => {
      if (clientRef.current !== im) return;
      if (!event?.userId || event.userId.trim() !== uid) return;
      setUser((prev) => {
        if (!prev || prev.userId !== uid) return prev;
        const nextNickname = event.profile?.nickname?.trim();
        const hasAvatar = typeof event.profile?.avatar === "string";
        const hasSignature = typeof event.profile?.signature === "string";
        return {
          ...prev,
          ...(nextNickname ? { nickname: nextNickname } : {}),
          ...(hasAvatar ? { avatar: event.profile.avatar?.trim() || undefined } : {}),
          ...(hasSignature ? { signature: event.profile.signature } : {}),
        };
      });
    });

    unwatchRef.current = () => {
      stopWatch();
      im.off("connection:kicked", onKicked);
      unsubProfileChanged();
    };

    setError(null);
    void im.user
      .getProfile(uid)
      .then((profile) => {
        if (clientRef.current !== im || !profile) return;
        setUser((prev) => {
          if (!prev || prev.userId !== uid) return prev;
          return {
            ...prev,
            nickname: profile.nickname?.trim() || prev.nickname,
            avatar: profile.avatar !== undefined ? profile.avatar?.trim() || undefined : prev.avatar,
            signature: profile.signature !== undefined ? profile.signature : prev.signature,
            sex: typeof profile.sex === "number" ? profile.sex : prev.sex,
            region: profile.region !== undefined ? profile.region : prev.region,
          };
        });
      })
      .catch(() => {
        /* 首屏拉取完整个人资料失败时保留登录态基础字段 */
      });
    void im.openUserStore(uid).catch(() => {
      /* 本地存储打开失败不阻塞已认证会话 */
    });
    void im.config.fetch({ startup: "resume" }).catch(() => {
      /* 会话态配置同步失败不阻塞已登录状态 */
    });
  }, []);

  const ensureAuthClient = useCallback(async (): Promise<AuthClient> => {
    if (!configured) {
      throw new Error(
        "尚未在 .env.local 配置 NEXT_PUBLIC_IM_APP_ID、NEXT_PUBLIC_IM_CLIENT_SECRET 与导航地址",
      );
    }
    if (authClientRef.current) return authClientRef.current;
    if (authClientPromiseRef.current) return authClientPromiseRef.current;

    const pending = (async () => {
      const { createAuthClient } = await import("@astro/sdk/browser/auth");
      const auth = createAuthClient(config);
      auth.on?.("error", () => {});
      await auth.connect();
      authClientRef.current = auth;
      return auth;
    })();
    authClientPromiseRef.current = pending;
    const clearPending = () => {
      if (authClientPromiseRef.current === pending) authClientPromiseRef.current = null;
    };
    void pending.then(clearPending, clearPending);
    return pending;
  }, [configured, config]);

  // 冷启动：先尝试 smartLogin 恢复会话；未登录则建立匿名 AuthClient 并拉取后台登录配置
  useEffect(() => {
    if (!configured) {
      setRestoring(false);
      setAuthConfigLoading(false);
      setAvailability("unconfigured");
      return;
    }

    let cancelled = false;

    void (async () => {
      const savedUserId = readPersistedUserId();
      if (savedUserId) {
        let restoringClient: IMClient | null = null;
        try {
          const { createClient } = await import("@astro/sdk/browser");
          if (cancelled) return;
          const im = ensureSmartLoginPromotesConnection(
            createClient(config, { logLevel: "warn" }),
          );
          restoringClient = im;
          im.on("error", () => {});
          await im.connect();
          await im.user.smartLogin();
          if (cancelled) {
            im.dispose();
            return;
          }
          restoringClient = null;
          bindImClient(im, savedUserId);
          setRestoring(false);
          setAuthConfigLoading(false);
          return;
        } catch {
          restoringClient?.dispose();
          if (cancelled) return;
          /* 恢复失败后退回匿名配置拉取并进入登录页 */
        }
      }

      if (!cancelled) setRestoring(false);

      // 未登录态：建立匿名 AuthClient 并拉取后台登录/注册方式配置
      setAuthConfigLoading(true);
      let anonymousAuth: AuthClient | null = null;
      try {
        const auth = await ensureAuthClient();
        anonymousAuth = auth;
        if (cancelled) {
          try {
            auth.dispose();
          } catch {
            /* 已在卸载清理中销毁 */
          }
          if (authClientRef.current === auth) authClientRef.current = null;
          return;
        }
        await auth.config.fetch({ startup: "anonymous" });
        // 用户可能在配置拉取完成前已提交登录并交接该 AuthClient，此时不要再回写匿名态
        if (cancelled || authClientRef.current !== auth) return;
        setAuthConfig(
          mapClientAuthConfig({
            login: auth.config.getLoginMethods(),
            register: auth.config.getRegisterMethods(),
            isMustInviteCode: auth.config.get("is_must_invite_code"),
            registerInviteCode: auth.config.get("register_invite_code"),
            registerSwitchAccount: auth.config.get("register_switch_account"),
            enableCaptchaForRegister: auth.config.get("enable_captcha_for_register"),
            loginCaptchaThreshold: auth.config.get("login_captcha_threshold"),
          }),
        );
        setAvailability("offline");
        // 被踢下线的提示需要保留到用户看到登录页，不能被匿名配置成功后的清空覆盖
        setError(sessionNoticeRef.current);
      } catch (err) {
        if (!cancelled && anonymousAuth && authClientRef.current === anonymousAuth) {
          setAvailability("offline");
          setError(extractErrorMessage(err, "获取登录配置失败，请检查网络连接"));
        }
      } finally {
        if (!cancelled) setAuthConfigLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      unwatchRef.current();
      authClientRef.current?.dispose();
      authClientRef.current = null;
      authClientPromiseRef.current = null;
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, [configured, config, bindImClient, authAttempt, ensureAuthClient]);

  const adoptAuthClient = useCallback(
    async (auth: AuthClient) => {
      const { createClient } = await import("@astro/sdk/browser");
      if (authClientRef.current === auth) authClientRef.current = null;
      const handoff = auth.detachForHandoff();
      const im = ensureSmartLoginPromotesConnection(
        createClient(
          { ...config, serverUrl: handoff.serverUrl },
          { handoff, logLevel: "warn" },
        ),
      );
      bindImClient(im, handoff.session.user.userId);
    },
    [config, bindImClient],
  );

  const requestCaptcha = useCallback(
    async (scene: string, contact: string) => {
      const auth = await ensureAuthClient();
      const { CaptchaType } = await import("@astro/sdk/browser/auth");
      const issued = await auth.captcha.getCaptcha({
        scene,
        type: contact.includes("@") ? CaptchaType.EMAIL : CaptchaType.SMS,
        value: contact.trim(),
      });
      captchaIdRef.current = issued.captchaId;
    },
    [ensureAuthClient],
  );

  const requestImageCaptcha = useCallback(
    async (scene: string): Promise<string> => {
      const auth = await ensureAuthClient();
      const { CaptchaType } = await import("@astro/sdk/browser/auth");
      const issued = await auth.captcha.getCaptcha({ scene, type: CaptchaType.IMAGE });
      captchaIdRef.current = issued.captchaId;
      const image = issued.imageData ?? "";
      return image.startsWith("data:") ? image : `data:image/png;base64,${image}`;
    },
    [ensureAuthClient],
  );

  const loginWithChannel = useCallback(
    async ({ method, account = "", contact = "", password, captchaAnswer = "" }: LoginChannelInput) => {
      sessionNoticeRef.current = null;
      setError(null);
      setAvailability("connecting");
      const auth = await ensureAuthClient();
      try {
        const trimmedAnswer = captchaAnswer.trim();
        const captchaOptions = trimmedAnswer
          ? { captchaId: captchaIdRef.current || undefined, captchaAnswer: trimmedAnswer }
          : undefined;
        if (trimmedAnswer && !captchaIdRef.current) {
          throw new Error("图形验证码已失效，请点击刷新后重试");
        }
        if (method === "phone") {
          const phone = contact.trim();
          await auth.user.login(phone, password, { phone, ...captchaOptions });
        } else if (method === "email") {
          const email = contact.trim();
          await auth.user.login(email, password, { email, ...captchaOptions });
        } else {
          await auth.user.login(account.trim(), password, captchaOptions);
        }
        captchaIdRef.current = "";
        await adoptAuthClient(auth);
      } catch (err) {
        const failure = toAuthFailure(err, "账号或密码错误，登录失败");
        setAvailability("offline");
        if (failure.captchaChallenge) {
          // 命中 1-RTT 登录图形验证码挑战（5015040/5015050/5015060）：
          // 保留现有 AuthClient 以便立刻拉取新图形码，并清空已被服务端一次性核销的旧 captchaId
          captchaIdRef.current = "";
          throw failure;
        }
        authClientRef.current?.dispose();
        authClientRef.current = null;
        setAuthAttempt((n) => n + 1);
        setError(failure.message);
        throw failure;
      }
    },
    [ensureAuthClient, adoptAuthClient],
  );

  const registerWithChannel = useCallback(
    async ({ method, account = "", contact = "", password, code = "", inviteCode }: RegisterChannelInput) => {
      sessionNoticeRef.current = null;
      setError(null);
      setAvailability("connecting");
      const auth = await ensureAuthClient();
      try {
        const captcha = code.trim()
          ? { captchaId: captchaIdRef.current, answer: code.trim() }
          : undefined;
        if (method !== "account" && !captchaIdRef.current) {
          throw new Error("请先获取验证码");
        }
        const bizCode = inviteCode?.trim() || undefined;
        if (method === "phone") {
          const phone = contact.trim();
          await auth.user.register(phone, password, {
            phone,
            registerType: 1,
            captcha,
            bizCode,
          });
        } else if (method === "email") {
          const email = contact.trim();
          await auth.user.register(email, password, {
            email,
            registerType: 2,
            captcha,
            bizCode,
          });
        } else {
          await auth.user.register(account.trim(), password, {
            registerType: 0,
            captcha,
            bizCode,
          });
        }
        await adoptAuthClient(auth);
      } catch (err) {
        authClientRef.current?.dispose();
        authClientRef.current = null;
        setAuthAttempt((n) => n + 1);
        const failure = toAuthFailure(err, "注册失败，请检查输入信息");
        setAvailability("offline");
        // 账号已存在是可引导场景：留给登录页提示并切换到登录，避免全局错误在登录态下残留旧文案
        if (!failure.duplicateField) setError(failure.message);
        throw failure;
      }
    },
    [ensureAuthClient, adoptAuthClient],
  );

  const loginWithAccount = useCallback(
    (account: string, password: string) =>
      loginWithChannel({ method: "account", account, password }),
    [loginWithChannel],
  );

  const registerWithAccount = useCallback(
    (account: string, password: string) =>
      registerWithChannel({ method: "account", account, password }),
    [registerWithChannel],
  );

  const patchUserProfile = useCallback((patch: Partial<Omit<MistoUser, "userId">>) => {
    setUser((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        ...(patch.nickname !== undefined
          ? { nickname: patch.nickname.trim() || prev.nickname }
          : {}),
        ...(patch.avatar !== undefined ? { avatar: patch.avatar.trim() || undefined } : {}),
        ...(patch.signature !== undefined ? { signature: patch.signature } : {}),
        ...(patch.sex !== undefined ? { sex: patch.sex } : {}),
        ...(patch.region !== undefined ? { region: patch.region } : {}),
      };
    });
  }, []);

  const logout = useCallback(async () => {
    sessionNoticeRef.current = null;
    const active = clientRef.current;
    unwatchRef.current();
    unwatchRef.current = () => {};
    clientRef.current = null;
    setClient(null);
    setUser(null);
    setLatencyMs(null);
    setAvailability(configured ? "offline" : "unconfigured");
    if (active) {
      try {
        await active.user.logout();
      } catch {
        /* 远端退出失败时仍清理本机会话 */
      } finally {
        active.dispose();
      }
    }
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("im_token");
      localStorage.removeItem("im_refresh_token");
      localStorage.removeItem("im_user_id");
    }
    setAuthAttempt((n) => n + 1);
  }, [configured]);

  const value = useMemo<MistoSdkContextValue>(
    () => ({
      configured,
      availability,
      latencyMs,
      restoring,
      authConfig,
      authConfigLoading,
      user,
      client,
      error,
      requestCaptcha,
      requestImageCaptcha,
      loginWithChannel,
      registerWithChannel,
      loginWithAccount,
      registerWithAccount,
      patchUserProfile,
      logout,
    }),
    [
      configured,
      availability,
      latencyMs,
      restoring,
      authConfig,
      authConfigLoading,
      user,
      client,
      error,
      requestCaptcha,
      requestImageCaptcha,
      loginWithChannel,
      registerWithChannel,
      loginWithAccount,
      registerWithAccount,
      patchUserProfile,
      logout,
    ],
  );

  return <MistoSdkContext.Provider value={value}>{children}</MistoSdkContext.Provider>;
}

export function useMistoSdk(): MistoSdkContextValue {
  const ctx = useContext(MistoSdkContext);
  if (!ctx) throw new Error("useMistoSdk must be used within MistoSdkProvider");
  return ctx;
}
