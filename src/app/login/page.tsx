"use client";
/** Misto · 奇点登录与注册页：登录/注册方式、验证码与邀请码完全由后台配置驱动。 */
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { AmbientBackdrop } from "@/shared/ui/AmbientBackdrop";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { MistoLogo } from "@/shared/ui/MistoLogo";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import type { AuthChannel } from "@/adapters/sdk/clientAuthConfig";
import {
  findDuplicateAccountField,
  findLoginCaptchaChallenge,
  type DuplicateAccountField,
  type LoginCaptchaChallengeKind,
} from "@/adapters/sdk/authErrors";

const APP_FULL_NAME = process.env.NEXT_PUBLIC_APP_FULL_NAME || "奇点";
const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "奇点";

type AuthMode = "login" | "register";

const CHANNEL_LABELS: Record<AuthChannel, string> = {
  account: "账号密码",
  phone: "手机号",
  email: "邮箱",
};

const DEFAULT_FALLBACK_CHANNELS: AuthChannel[] = ["account"];

/** 注册撞号时按渠道给出可行动的提示，并自动切到登录态。 */
const DUPLICATE_ACCOUNT_PROMPTS: Record<DuplicateAccountField, string> = {
  account: "该账号已存在，已切换到登录，请直接登录",
  phone: "该手机号已注册，已切换到登录，请直接登录",
  email: "该邮箱已注册，已切换到登录，请直接登录",
};

export default function LoginPage() {
  const router = useRouter();
  const {
    configured,
    user,
    restoring,
    authConfig,
    authConfigLoading,
    error: sdkError,
    requestCaptcha,
    requestImageCaptcha,
    loginWithChannel,
    registerWithChannel,
  } = useMistoSdk();

  const [mode, setMode] = useState<AuthMode>("login");
  const [loginMethod, setLoginMethod] = useState<AuthChannel>("account");
  const [registerMethod, setRegisterMethod] = useState<AuthChannel>("account");

  const [account, setAccount] = useState("");
  const [contact, setContact] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [captchaImage, setCaptchaImage] = useState("");
  const [loginCaptchaRequired, setLoginCaptchaRequired] = useState(false);
  const [codeSent, setCodeSent] = useState(false);

  const [agreed, setAgreed] = useState(false); // 合规要求：默认不勾选
  const [submitting, setSubmitting] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [legalDoc, setLegalDoc] = useState<"terms" | "privacy" | null>(null);
  const [feedback, setFeedback] = useState("");
  // 与错误文案分开：重复注册属于可引导场景，用中性色提示而非报错红
  const [notice, setNotice] = useState("");
  const [redirectTo, setRedirectTo] = useState("/");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const nextRedirect = params.get("redirect")?.trim() || "";
    if (nextRedirect.startsWith("/") && !nextRedirect.startsWith("//")) {
      setRedirectTo(nextRedirect);
    }
    const presetInvite = params.get("inviteCode")?.trim() || "";
    if (presetInvite) {
      setInviteCode(presetInvite);
    }
    const presetMode = params.get("mode")?.trim();
    if (presetMode === "register" || presetMode === "login") {
      setMode(presetMode);
    }
  }, []);

  const loginChannels = useMemo(
    () => authConfig?.login ?? DEFAULT_FALLBACK_CHANNELS,
    [authConfig],
  );
  // 配置拉取期间先用默认渠道渲染表单，避免整块骨架屏长时间阻塞首屏输入
  const registerChannels = useMemo(
    () =>
      authConfig?.register ??
      (configured && !authConfigLoading ? [] : DEFAULT_FALLBACK_CHANNELS),
    [authConfig, configured, authConfigLoading],
  );

  const activeChannels = mode === "login" ? loginChannels : registerChannels;
  const activeMethod = mode === "login" ? loginMethod : registerMethod;
  const canRegister = !authConfig || registerChannels.length > 0;
  const needsAccountImageCaptcha =
    mode === "register" &&
    activeMethod === "account" &&
    Boolean(authConfig?.enableCaptchaForRegister);
  const needsLoginImageCaptcha =
    mode === "login" && (loginCaptchaRequired || Boolean(authConfig?.requireCaptchaForLogin));
  const needsImageCaptcha = needsAccountImageCaptcha || needsLoginImageCaptcha;
  const imageCaptchaScene = mode === "register" ? "register" : "login";
  const needsContactCode =
    mode === "register" && (activeMethod === "phone" || activeMethod === "email");

  // 后台配置到达后，自动对齐当前选中的渠道
  useEffect(() => {
    if (loginChannels.length > 0 && !loginChannels.includes(loginMethod)) {
      setLoginMethod(loginChannels[0]);
    }
  }, [loginChannels, loginMethod]);

  useEffect(() => {
    if (registerChannels.length > 0 && !registerChannels.includes(registerMethod)) {
      setRegisterMethod(registerChannels[0]);
    }
  }, [registerChannels, registerMethod]);

  useEffect(() => {
    if (user) {
      router.replace(redirectTo);
    }
  }, [user, router, redirectTo]);

  useEffect(() => {
    if (!needsImageCaptcha) return;
    let cancelled = false;
    void requestImageCaptcha(imageCaptchaScene)
      .then((img) => {
        if (!cancelled) setCaptchaImage(img);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [needsImageCaptcha, imageCaptchaScene, requestImageCaptcha]);

  const handleSendCode = async () => {
    if (!contact.trim()) {
      setFeedback(activeMethod === "email" ? "请输入邮箱地址" : "请输入手机号");
      return;
    }
    setSendingCode(true);
    setFeedback("");
    try {
      await requestCaptcha(mode === "register" ? "register" : "login", contact.trim());
      setCodeSent(true);
      setFeedback("验证码已发送，请注意查收");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "验证码发送失败");
    } finally {
      setSendingCode(false);
    }
  };

  const handleRefreshImageCaptcha = async (scene: string = imageCaptchaScene) => {
    try {
      const img = await requestImageCaptcha(scene);
      setCaptchaImage(img);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "图形验证码获取失败");
    }
  };

  /** 登录命中 1-RTT 图形验证码挑战（5015040/5015050/5015060）时，展开并立即刷新图形码。 */
  const handleLoginCaptchaChallenge = (kind: LoginCaptchaChallengeKind) => {
    const alreadyVisible = needsLoginImageCaptcha;
    setLoginCaptchaRequired(true);
    setCode("");
    setCaptchaImage("");
    if (kind === "required" && !alreadyVisible) {
      setNotice("请完成图形验证码校验后继续登录");
      setFeedback("");
    } else if (kind === "expired") {
      setNotice("");
      setFeedback("图形验证码已过期，已为您刷新，请重新输入");
    } else if (kind === "invalid") {
      setNotice("");
      setFeedback("图形验证码错误，已为您刷新，请重新输入");
    } else {
      setNotice("");
      setFeedback("请输入图形验证码后重试");
    }
    if (alreadyVisible) {
      void handleRefreshImageCaptcha("login");
    }
  };

  /** 注册撞号时：提示并切到登录，保留已填账号与密码，用户只需再点一次登录。 */
  const handleDuplicateAccount = (field: DuplicateAccountField) => {
    if (loginChannels.length === 0) {
      setFeedback("该账号已存在，但当前后台暂未开放登录方式，请联系管理员");
      return;
    }
    setNotice(DUPLICATE_ACCOUNT_PROMPTS[field]);
    setFeedback("");
    setLoginMethod(loginChannels.includes(field) ? field : loginChannels[0]);
    setMode("login");
    setCode("");
    setCodeSent(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice("");
    if (!agreed) {
      setFeedback("请先阅读并勾选《用户协议》与《隐私政策》");
      return;
    }
    if (activeChannels.length === 0) {
      setFeedback(mode === "login" ? "当前后台暂未开放登录方式" : "当前后台暂未开放注册");
      return;
    }
    if (activeMethod === "account" && !account.trim()) {
      setFeedback("请输入账号");
      return;
    }
    if ((activeMethod === "phone" || activeMethod === "email") && !contact.trim()) {
      setFeedback(activeMethod === "email" ? "请输入邮箱地址" : "请输入手机号");
      return;
    }
    if (password.length < 6) {
      setFeedback("请输入至少 6 位密码");
      return;
    }
    if (mode === "register" && authConfig?.mustInviteCode && !inviteCode.trim()) {
      setFeedback("当前需要填写邀请码才可注册");
      return;
    }
    if ((needsContactCode || needsImageCaptcha) && !code.trim()) {
      setFeedback("请输入验证码");
      return;
    }

    setSubmitting(true);
    setFeedback("");
    try {
      if (mode === "register") {
        await registerWithChannel({
          method: activeMethod,
          account,
          contact,
          password,
          code,
          inviteCode,
        });
      } else {
        await loginWithChannel({
          method: activeMethod,
          account,
          contact,
          password,
          captchaAnswer: needsLoginImageCaptcha ? code : undefined,
        });
      }
      router.replace(redirectTo);
    } catch (err) {
      const duplicateField = mode === "register" ? findDuplicateAccountField(err) : null;
      const captchaChallenge = mode === "login" ? findLoginCaptchaChallenge(err) : null;
      if (duplicateField) {
        handleDuplicateAccount(duplicateField);
      } else if (captchaChallenge) {
        handleLoginCaptchaChallenge(captchaChallenge);
      } else {
        setFeedback(err instanceof Error ? err.message : "认证失败，请重试");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex h-dvh w-full items-center justify-center overflow-x-hidden overflow-y-auto bg-[var(--e-bg)] p-4 text-[var(--e-ink)]">
      <AmbientBackdrop mode="fixed" />

      <main className="relative z-10 w-full max-w-[420px] rounded-[20px] bg-[var(--e-glass)] backdrop-blur-2xl border border-[var(--e-border)] shadow-[var(--e-shadow)] p-5 sm:p-7 space-y-5">
        <div className="flex flex-col items-center text-center gap-2">
          <MistoLogo className="h-12 w-12 shrink-0 drop-shadow-[0_6px_16px_rgba(79,70,229,0.28)]" />
          <h1 className="text-xl font-semibold tracking-tight">
            {mode === "login"
              ? `登录 ${APP_FULL_NAME}`
              : `注册 ${APP_FULL_NAME}账号`}
          </h1>
          <p className="text-xs text-[var(--e-muted)]">
            {authConfigLoading
              ? "正在同步登录方式，可先填写信息"
              : "少爬楼，多同频 · AI 轻兴趣社群"}
          </p>
        </div>

        {/* 仅当后台配置开放 2 种及以上渠道时展示切换槽 */}
        {activeChannels.length >= 2 && (
          <div className="flex justify-center">
            <SegmentedControl<AuthChannel>
              value={activeMethod}
              onChange={(next) => {
                if (mode === "login") setLoginMethod(next);
                else setRegisterMethod(next);
                setFeedback("");
                setNotice("");
                setCode("");
                setCodeSent(false);
              }}
              options={activeChannels.map((ch) => ({
                value: ch,
                label: CHANNEL_LABELS[ch],
              }))}
            />
          </div>
        )}

        {!authConfigLoading && activeChannels.length === 0 ? (
          <div className="rounded-xl p-4 text-center text-xs bg-[var(--e-subtle)] text-[var(--e-muted)]">
            {mode === "login" ? "后台暂未开放登录方式，请联系管理员" : "后台暂未开放新用户注册"}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {activeMethod === "account" ? (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--e-ink2)]">账号</label>
                <input
                  type="text"
                  autoComplete="username"
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder="请输入账号（字母、数字或下划线）"
                  className="w-full h-10 px-3 rounded-[10px] bg-[var(--e-surface)] border border-[var(--e-border-strong)] outline-none focus:border-[var(--e-accent)] text-sm"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--e-ink2)]">
                  {activeMethod === "email" ? "邮箱" : "手机号"}
                </label>
                <input
                  type={activeMethod === "email" ? "email" : "tel"}
                  autoComplete={activeMethod === "email" ? "email" : "tel"}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={activeMethod === "email" ? "请输入邮箱地址" : "请输入手机号"}
                  className="w-full h-10 px-3 rounded-[10px] bg-[var(--e-surface)] border border-[var(--e-border-strong)] outline-none focus:border-[var(--e-accent)] text-sm"
                />
              </div>
            )}

            {needsContactCode && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--e-ink2)]">验证码</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="请输入收到的验证码"
                    className="flex-1 h-10 px-3 rounded-[10px] bg-[var(--e-surface)] border border-[var(--e-border-strong)] outline-none focus:border-[var(--e-accent)] text-sm"
                  />
                  <Button
                    variant="soft"
                    className="h-10 shrink-0"
                    disabled={sendingCode}
                    onClick={() => void handleSendCode()}
                  >
                    {sendingCode ? "发送中…" : codeSent ? "重新获取" : "获取验证码"}
                  </Button>
                </div>
              </div>
            )}

            {needsImageCaptcha && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--e-ink2)]">图形验证码</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="请输入右侧字符"
                    className="flex-1 h-10 px-3 rounded-[10px] bg-[var(--e-surface)] border border-[var(--e-border-strong)] outline-none focus:border-[var(--e-accent)] text-sm"
                  />
                  {captchaImage ? (
                    <img
                      src={captchaImage}
                      alt="图形验证码"
                      onClick={() => void handleRefreshImageCaptcha()}
                      title="点击刷新验证码"
                      className="h-10 w-24 rounded-[10px] border border-[var(--e-border)] cursor-pointer object-cover"
                    />
                  ) : (
                    <Button
                      variant="glass"
                      className="h-10"
                      onClick={() => void handleRefreshImageCaptcha()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      获取
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--e-ink2)]">密码</label>
              <input
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "login" ? "请输入密码" : "请设置至少 6 位登录密码"}
                className="w-full h-10 px-3 rounded-[10px] bg-[var(--e-surface)] border border-[var(--e-border-strong)] outline-none focus:border-[var(--e-accent)] text-sm"
              />
            </div>

            {mode === "register" && authConfig?.showInviteCode && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--e-ink2)]">
                  邀请码{authConfig.mustInviteCode ? "（必填）" : "（选填）"}
                </label>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="请输入邀请码"
                  className="w-full h-10 px-3 rounded-[10px] bg-[var(--e-surface)] border border-[var(--e-border-strong)] outline-none focus:border-[var(--e-accent)] text-sm"
                />
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              disabled={submitting || restoring}
              className="w-full h-10 text-sm"
            >
              {submitting
                ? mode === "login"
                  ? "正在登录…"
                  : "正在注册…"
                : mode === "login"
                  ? "登录"
                  : "注册并登录"}
            </Button>
          </form>
        )}

        {canRegister && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => {
                setMode((m) => (m === "login" ? "register" : "login"));
                setFeedback("");
                setNotice("");
                setCode("");
                setCaptchaImage("");
                setLoginCaptchaRequired(false);
                setCodeSent(false);
              }}
              className="text-xs text-[var(--e-accent)] hover:underline cursor-pointer"
            >
              {mode === "login" ? "没有账号？去注册" : "已有账号？返回登录"}
            </button>
          </div>
        )}

        {notice && (
          <p className="text-xs text-center text-[var(--e-accent)] leading-relaxed">
            {notice}
          </p>
        )}

        {(feedback || sdkError) && (
          <p className="text-xs text-center text-[var(--e-danger)] leading-relaxed">
            {feedback || sdkError}
          </p>
        )}

        <label className="flex items-start gap-2 text-xs text-[var(--e-muted)] cursor-pointer select-none pt-1">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="mt-0.5 accent-[var(--e-accent)]"
          />
          <span className="leading-relaxed">
            我已阅读并同意
            <button
              type="button"
              onClick={() => setLegalDoc("terms")}
              className="text-[var(--e-accent)] mx-0.5 hover:underline cursor-pointer"
            >
              《用户服务协议》
            </button>
            与
            <button
              type="button"
              onClick={() => setLegalDoc("privacy")}
              className="text-[var(--e-accent)] mx-0.5 hover:underline cursor-pointer"
            >
              《隐私政策》
            </button>
          </span>
        </label>
      </main>

      <Dialog
        open={legalDoc !== null}
        onClose={() => setLegalDoc(null)}
        title={legalDoc === "terms" ? "用户服务协议" : "隐私政策"}
        subtitle={`${APP_FULL_NAME}（${APP_NAME}）`}
        size="md"
        footer={
          <Button variant="primary" onClick={() => setLegalDoc(null)}>
            我已了解
          </Button>
        }
      >
        <p className="text-xs leading-relaxed text-[var(--e-ink2)]">
          {legalDoc === "terms"
            ? "欢迎使用奇点（Misto）。请文明交流，禁止发布违法违规、色情低俗或涉诈引流信息；平台提供全站举报、拉黑与 24 小时审核处置机制。"
            : "我们仅在提供即时通讯与兴趣社群服务所必需的最小范围内收集账号、设备与消息路由信息，您可随时在「设置」中管理隐私或永久注销账号。"}
        </p>
      </Dialog>
    </div>
  );
}
