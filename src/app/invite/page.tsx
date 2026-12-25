"use client";
/** Misto · 奇点社群邀请落地页（/invite/?code=XXX）：支持骨架加载、未登录引导登录/注册后回跳、已登录校验并一键加入社群。 */
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  LogIn,
  ShieldAlert,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import type { Community, InviteValidateResult } from "@astro/sdk/browser";
import { AmbientBackdrop } from "@/shared/ui/AmbientBackdrop";
import { Button } from "@/shared/ui/Button";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { MistoLogo } from "@/shared/ui/MistoLogo";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";

const APP_FULL_NAME = process.env.NEXT_PUBLIC_APP_FULL_NAME || "奇点";
const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "奇点";

const ACCESS_RULE_LABEL: Record<string, string> = {
  open: "开放加入",
  apply: "需审批",
  invite: "仅邀请",
};

function InviteCardSkeleton() {
  return (
    <div className="space-y-5 py-2" aria-busy="true" aria-label="正在校验社群邀请信息">
      <div className="flex flex-col items-center gap-3">
        <div className="h-16 w-16 animate-pulse rounded-[20px] bg-[var(--e-subtle)]" />
        <div className="h-5 w-40 animate-pulse rounded-md bg-[var(--e-subtle)]" />
        <div className="h-3.5 w-56 animate-pulse rounded-md bg-[var(--e-subtle)]/75" />
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="h-14 animate-pulse rounded-[12px] bg-[var(--e-subtle)]" />
        <div className="h-14 animate-pulse rounded-[12px] bg-[var(--e-subtle)]" />
      </div>
      <div className="h-11 w-full animate-pulse rounded-[12px] bg-[var(--e-subtle)]" />
    </div>
  );
}

function InvitePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { client, user, restoring } = useMistoSdk();

  const initialCode = (
    searchParams.get("code") ||
    searchParams.get("biz_code") ||
    ""
  ).trim();

  const [code, setCode] = useState(initialCode);
  const [manualInput, setManualInput] = useState(initialCode);

  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<InviteValidateResult | null>(null);
  const [community, setCommunity] = useState<Community | null>(null);
  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const [alreadyJoined, setAlreadyJoined] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [requestMessage, setRequestMessage] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinStatus, setJoinStatus] = useState<"idle" | "joined" | "pending">("idle");

  useEffect(() => {
    if (initialCode && initialCode !== code) {
      setCode(initialCode);
      setManualInput(initialCode);
    }
  }, [initialCode, code]);

  const loadInviteDetail = useCallback(
    async (bizCode: string) => {
      if (!client || !user || !bizCode) return;
      setValidating(true);
      setErrorMsg("");
      setValidation(null);
      setCommunity(null);
      setOnlineCount(null);
      setAlreadyJoined(false);
      setJoinStatus("idle");

      try {
        const res = await client.invite.validate(bizCode);
        setValidation(res);
        if (!res.isValid) {
          setErrorMsg(res.reason || "该邀请链接已失效、过期或被暂停");
          return;
        }

        const cmtyId = (res.sourceId || "").trim();
        if (cmtyId) {
          const [infoRes, onlineRes, myRes] = await Promise.allSettled([
            client.cmty.info(cmtyId),
            client.cmty.onlineCount(cmtyId),
            client.cmty.list({ page: 1, pageSize: 100 }),
          ]);

          if (infoRes.status === "fulfilled" && infoRes.value) {
            setCommunity(infoRes.value);
            if (infoRes.value.isMember) {
              setAlreadyJoined(true);
            }
          }
          if (onlineRes.status === "fulfilled" && onlineRes.value) {
            setOnlineCount(onlineRes.value.onlineCount);
          }
          if (myRes.status === "fulfilled") {
            const joined = (myRes.value.communities ?? []).some(
              (c) => c.communityId === cmtyId && c.isMember !== false,
            );
            if (joined) setAlreadyJoined(true);
          }
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "校验邀请码失败，请稍后重试",
        );
      } finally {
        setValidating(false);
      }
    },
    [client, user],
  );

  useEffect(() => {
    if (restoring || !user || !client || !code) return;
    void loadInviteDetail(code);
  }, [restoring, user, client, code, loadInviteDetail]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualInput.trim();
    if (!cleaned) return;
    setCode(cleaned);
    router.replace(`/invite/?code=${encodeURIComponent(cleaned)}`);
  };

  const handleAcceptInvite = async () => {
    if (!client || !validation?.sourceId) return;
    setJoining(true);
    setErrorMsg("");
    try {
      const communityId = validation.sourceId;
      await client.cmty.join({
        communityId,
        inviteCode: code,
        inviteLink: typeof window !== "undefined" ? window.location.href : undefined,
        requestMessage: requestMessage.trim() || undefined,
      });
      if (community?.accessRule === "apply") {
        setJoinStatus("pending");
      } else {
        setJoinStatus("joined");
        window.setTimeout(() => {
          router.replace(`/?cosmos=${encodeURIComponent(communityId)}`);
        }, 700);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "加入社群失败";
      if (msg.includes("已") && (msg.includes("成员") || msg.includes("加入"))) {
        setAlreadyJoined(true);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setJoining(false);
    }
  };

  const currentInvitePath = code ? `/invite/?code=${encodeURIComponent(code)}` : "/invite/";
  const loginHref = `/login/?redirect=${encodeURIComponent(currentInvitePath)}&mode=login${
    code ? `&inviteCode=${encodeURIComponent(code)}` : ""
  }`;
  const registerHref = `/login/?redirect=${encodeURIComponent(currentInvitePath)}&mode=register${
    code ? `&inviteCode=${encodeURIComponent(code)}` : ""
  }`;

  const communityName =
    community?.communityName || validation?.sourceName || "奇点社群";
  const inviterName =
    validation?.inviterNickname || validation?.inviterUsername || "社群成员";

  return (
    <div className="relative flex h-dvh w-full items-center justify-center overflow-x-hidden overflow-y-auto bg-[var(--e-bg)] px-4 py-8 text-[var(--e-ink)]">
      <AmbientBackdrop mode="fixed" />

      <div className="relative z-10 w-full max-w-[460px] rounded-[24px] border border-[var(--e-border)] bg-[var(--e-glass)] p-5 sm:p-7 backdrop-blur-2xl shadow-[var(--e-shadow)]">
        {/* 顶部品牌条 */}
        <div className="mb-5 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <MistoLogo className="h-7 w-7 shrink-0" />
            <span className="text-[14.5px] font-semibold tracking-tight text-[var(--e-ink)]">
              {APP_NAME}
            </span>
          </Link>
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--e-active)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--e-accent)]">
            <Sparkles className="h-3 w-3" />
            社群邀请
          </span>
        </div>

        {/* 1. 会话恢复或邀请校验骨架图 */}
        {restoring || validating ? (
          <InviteCardSkeleton />
        ) : !code ? (
          /* 2. URL 未带邀请码：支持手动输入邀请码 */
          <form onSubmit={handleManualSubmit} className="space-y-4">
            <div className="text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-[18px] bg-[var(--e-active)] text-[var(--e-accent)]">
                <UserPlus className="h-7 w-7" />
              </div>
              <h1 className="text-[18px] font-bold text-[var(--e-ink)]">输入邀请码加入社群</h1>
              <p className="mt-1 text-[12.5px] text-[var(--e-muted)]">
                粘贴好友分享给你的 {APP_FULL_NAME} 社群邀请码
              </p>
            </div>
            <input
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="例如：CMTY8K2X..."
              className="h-11 w-full rounded-[12px] border border-[var(--e-border-strong)] bg-[var(--e-surface)] px-3.5 text-[13.5px] text-[var(--e-ink)] outline-none focus:border-[var(--e-accent)]"
            />
            <Button type="submit" variant="primary" size="md" className="w-full h-10">
              <span>验证邀请码</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
        ) : !user ? (
          /* 3. 未登录访客：展示邀请卡片并引导登录/注册后自动回跳 */
          <div className="space-y-5 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[20px] bg-[var(--e-active)] text-[var(--e-accent)] shadow-sm">
              <UserPlus className="h-8 w-8" />
            </div>
            <div>
              <h1 className="text-[19px] font-bold tracking-tight text-[var(--e-ink)]">
                你收到一份社群邀请
              </h1>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--e-muted)]">
                登录或注册 {APP_FULL_NAME} 账号后，即可查看社群详情并一键加入。
              </p>
            </div>

            <div className="rounded-[14px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-4 py-3">
              <div className="text-[11px] text-[var(--e-muted)]">邀请码</div>
              <div className="mt-0.5 font-mono text-[15px] font-bold tracking-wider text-[var(--e-ink)]">
                {code}
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <Link href={loginHref} className="block">
                <Button variant="primary" size="md" className="w-full h-10">
                  <LogIn className="h-4 w-4" />
                  <span>登录并接受邀请</span>
                </Button>
              </Link>
              <Link href={registerHref} className="block">
                <Button variant="soft" size="md" className="w-full h-10">
                  <UserPlus className="h-4 w-4" />
                  <span>注册新账号并加入</span>
                </Button>
              </Link>
            </div>
          </div>
        ) : errorMsg && !validation?.isValid ? (
          /* 4. 邀请码无效/已过期 */
          <div className="space-y-4 py-2 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[rgba(220,38,38,0.08)] text-[var(--e-danger)]">
              <ShieldAlert className="h-7 w-7" />
            </div>
            <div>
              <h1 className="text-[18px] font-bold text-[var(--e-ink)]">邀请链接暂不可用</h1>
              <p className="mt-1.5 text-[13px] text-[var(--e-muted)]">{errorMsg}</p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <Button
                variant="soft"
                size="md"
                onClick={() => {
                  setCode("");
                  setManualInput("");
                  setErrorMsg("");
                  router.replace("/invite/");
                }}
              >
                换一个邀请码
              </Button>
              <Link href="/">
                <Button variant="primary" size="md">
                  返回首页
                </Button>
              </Link>
            </div>
          </div>
        ) : joinStatus === "joined" ? (
          /* 5. 加入成功过渡态 */
          <div className="space-y-3 py-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[var(--e-success)]" />
            <h1 className="text-[18px] font-bold text-[var(--e-ink)]">
              已加入「{communityName}」
            </h1>
            <p className="text-[12.5px] text-[var(--e-muted)]">正在为你进入社群工作区…</p>
          </div>
        ) : joinStatus === "pending" ? (
          /* 6. 需审核社群已提交申请 */
          <div className="space-y-4 py-4 text-center">
            <Clock className="mx-auto h-12 w-12 text-[var(--e-accent)]" />
            <div>
              <h1 className="text-[18px] font-bold text-[var(--e-ink)]">已提交加入申请</h1>
              <p className="mt-1.5 text-[13px] text-[var(--e-muted)]">
                「{communityName}」开启了入群审批，管理员通过后你将自动收到通知。
              </p>
            </div>
            <Link href="/" className="inline-block">
              <Button variant="primary" size="md">
                返回奇点
              </Button>
            </Link>
          </div>
        ) : (
          /* 7. 有效邀请详情卡 */
          <div className="space-y-5">
            {community?.appearance?.banner && (
              <div className="-mx-7 -mt-2 h-24 overflow-hidden border-y border-[var(--e-border)]">
                <img
                  src={community.appearance.banner}
                  alt={communityName}
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            <div className="flex flex-col items-center text-center">
              <MistoAvatar
                src={community?.communityAvatar}
                fallback={Array.from(communityName.trim())[0] || "社"}
                bg={community?.appearance?.themeColor || "#5B5BF0"}
                alt={communityName}
                className="h-16 w-16 rounded-[20px] text-[22px] shadow-md"
              />
              <p className="mt-3 text-[12px] text-[var(--e-muted)]">
                <span className="font-semibold text-[var(--e-ink2)]">{inviterName}</span>{" "}
                邀请你加入
              </p>
              <h1 className="mt-1 text-[20px] font-bold tracking-tight text-[var(--e-ink)]">
                {communityName}
              </h1>
              {community?.description && (
                <p className="mt-1.5 line-clamp-3 text-[12.5px] leading-relaxed text-[var(--e-muted)]">
                  {community.description}
                </p>
              )}
            </div>

            {/* 社群基础数据 */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3.5 py-2.5 text-center">
                <div className="flex items-center justify-center gap-1 text-[11px] text-[var(--e-muted)]">
                  <Users className="h-3.5 w-3.5" />
                  <span>社群成员</span>
                </div>
                <div className="mt-0.5 text-[15px] font-bold tabular-nums text-[var(--e-ink)]">
                  {community?.memberCount ?? "—"}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--e-border)] bg-[var(--e-surface-soft)] px-3.5 py-2.5 text-center">
                <div className="flex items-center justify-center gap-1 text-[11px] text-[var(--e-muted)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--e-online)]" />
                  <span>当前在线 / 规则</span>
                </div>
                <div className="mt-0.5 text-[13.5px] font-semibold text-[var(--e-ink)]">
                  {onlineCount !== null ? `${onlineCount} 在线` : "活跃中"}
                  {community?.accessRule && (
                    <span className="ml-1.5 text-[11.5px] font-normal text-[var(--e-muted)]">
                      · {ACCESS_RULE_LABEL[community.accessRule] ?? "开放加入"}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-[10px] border border-[rgba(220,38,38,0.2)] bg-[rgba(220,38,38,0.06)] px-3 py-2 text-[12px] text-[var(--e-danger)]">
                {errorMsg}
              </div>
            )}

            {alreadyJoined ? (
              <div className="space-y-2.5">
                <div className="rounded-[12px] bg-[var(--e-success-soft)] px-3.5 py-2 text-center text-[12.5px] font-medium text-[var(--e-success)]">
                  你已经是该社群成员
                </div>
                <Button
                  variant="primary"
                  size="md"
                  className="w-full h-10"
                  onClick={() =>
                    router.replace(
                      validation?.sourceId
                        ? `/?cosmos=${encodeURIComponent(validation.sourceId)}`
                        : "/",
                    )
                  }
                >
                  <span>进入社群</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {community?.accessRule === "apply" && (
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-[var(--e-muted)]">
                      入群附言（选填）
                    </label>
                    <input
                      value={requestMessage}
                      onChange={(e) => setRequestMessage(e.target.value)}
                      placeholder="简单介绍一下自己…"
                      className="h-10 w-full rounded-[11px] border border-[var(--e-border)] bg-[var(--e-surface)] px-3 text-[13px] text-[var(--e-ink)] outline-none focus:border-[var(--e-accent)]"
                    />
                  </div>
                )}

                <Button
                  variant="primary"
                  size="md"
                  className="w-full h-10"
                  disabled={joining || !validation?.sourceId}
                  onClick={() => void handleAcceptInvite()}
                >
                  <UserPlus className="h-4 w-4" />
                  <span>{joining ? "正在加入…" : "接受邀请并加入社群"}</span>
                </Button>

                <div className="text-center">
                  <Link
                    href="/"
                    className="text-[12px] text-[var(--e-muted)] hover:text-[var(--e-ink)]"
                  >
                    暂不加入，返回首页
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--e-bg)] px-4">
          <div className="w-full max-w-[460px] rounded-[24px] border border-[var(--e-border)] bg-[var(--e-glass)] p-7 backdrop-blur-xl">
            <InviteCardSkeleton />
          </div>
        </div>
      }
    >
      <InvitePageContent />
    </Suspense>
  );
}
