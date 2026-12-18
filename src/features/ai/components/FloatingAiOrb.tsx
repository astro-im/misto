"use client";
/** 悬浮奇点 AI 光球与 ⌘K 指令面板：接入 @astro/sdk@1.1.5 AiService，严格锁定目标文字频道消息快照并拦截空历史幻觉。 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { Brain, Command, Copy, Hash, Loader2, Sparkles, Square, Trash2 } from "lucide-react";
import { featureFlags } from "@/shared/config/features";
import {
  activeSpaceTabAtom,
  aiPanelRequestAtom,
  hubOpenAtom,
  type AiPanelRequest,
} from "@/shared/state/appAtoms";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import {
  activeChannelIdAtom,
  activeCosmosKeyAtom,
  activeForumChannelIdAtom,
  channelMessagesAtom,
  channelMessagesOwnerIdAtom,
  channelsAtom,
  cosmosMembersAtom,
  personaAtom,
  toastAtom,
} from "@/features/cosmos/model/mistoStore";
import { canAccessChannel } from "@/features/cosmos/permissions";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { syncChannelHistory } from "@/adapters/sdk/mistoSdkSync";
import {
  buildAiTurnsFromMessages,
  buildScopedChannelSkillPrompt,
  canReuseLocalChannelMessages,
  resolveTargetAiTextChannel,
  type AiChatTurnSeed,
} from "@/features/ai/aiChannelContext";

const POS_STORAGE_KEY = "misto.ai_orb.pos.v1";
const EDGE_MARGIN = 12;
const TOP_SAFE = 68;
const BOTTOM_SAFE = 72;

interface OrbPos {
  x: number;
  y: number;
}

interface AiMemoryItem {
  memoryId: string;
  summary: string;
  updateTime: number;
}

function getOrbSize() {
  if (typeof window === "undefined") return 44;
  return window.innerWidth >= 768 ? 48 : 44;
}

function clampPos(x: number, y: number): OrbPos {
  if (typeof window === "undefined") return { x, y };
  const size = getOrbSize();
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - size - EDGE_MARGIN);
  const maxY = Math.max(TOP_SAFE, window.innerHeight - size - BOTTOM_SAFE);
  return {
    x: Math.min(Math.max(EDGE_MARGIN, x), maxX),
    y: Math.min(Math.max(TOP_SAFE, y), maxY),
  };
}

function getDefaultPos(): OrbPos {
  if (typeof window === "undefined") return { x: 0, y: 0 };
  const size = getOrbSize();
  const isMobile = window.innerWidth < 768;
  const defaultBottom = isMobile ? 156 : 112;
  return clampPos(
    window.innerWidth - size - (isMobile ? 14 : 24),
    window.innerHeight - size - defaultBottom,
  );
}

export function FloatingAiOrb() {
  const { client, user } = useMistoSdk();
  const hubOpen = useAtomValue(hubOpenAtom);
  const activeCosmosKey = useAtomValue(activeCosmosKeyAtom);
  const activeChannelId = useAtomValue(activeChannelIdAtom);
  const channels = useAtomValue(channelsAtom);
  const members = useAtomValue(cosmosMembersAtom);
  const userPersona = useAtomValue(personaAtom);
  const channelMessages = useAtomValue(channelMessagesAtom);
  const channelMessagesOwnerId = useAtomValue(channelMessagesOwnerIdAtom);
  const [aiRequest, setAiRequest] = useAtom(aiPanelRequestAtom);
  const setSpaceTab = useSetAtom(activeSpaceTabAtom);
  const setActiveForumChannelId = useSetAtom(activeForumChannelIdAtom);
  const setToast = useSetAtom(toastAtom);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<string>("");
  const [answerMeta, setAnswerMeta] = useState<string>("");
  const [lastMode, setLastMode] = useState<"chat" | "summarize" | "chatToPost">("chat");
  const [lockedChannel, setLockedChannel] = useState<{ id: string; name: string } | null>(null);
  const [running, setRunning] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [persona, setPersona] = useState<{ name: string; bio: string } | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memories, setMemories] = useState<AiMemoryItem[]>([]);
  const [pos, setPos] = useState<OrbPos | null>(null);
  const [dragging, setDragging] = useState(false);

  const abortCtrlRef = useRef<AbortController | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const currentUserId = user?.userId ?? "";
  const visibleChannels = useMemo(() => {
    const myMember = members.find((m) => m.id === currentUserId);
    const effectiveRole = myMember?.roleCode || userPersona;
    return channels.filter(
      (c) =>
        canAccessChannel(c, currentUserId, effectiveRole) ||
        canAccessChannel(c, currentUserId, userPersona),
    );
  }, [channels, members, currentUserId, userPersona]);

  const ambientTargetChannel = useMemo(
    () =>
      resolveTargetAiTextChannel({
        channels: visibleChannels,
        activeChannelId,
        hubOpen,
      }),
    [visibleChannels, activeChannelId, hubOpen],
  );

  const effectiveDisplayChannel = lockedChannel ?? ambientTargetChannel;

  // 切换社群、频道或进出大厅时解除旧锁定频道，防止残留上一频道上下文
  useEffect(() => {
    setLockedChannel(null);
  }, [activeCosmosKey, activeChannelId, hubOpen]);

  const stopInflight = useCallback(() => {
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = null;
    setRunning(false);
  }, []);

  const resolveVerifiedChannelTurns = useCallback(
    async (
      targetChannelId: string,
      explicitReq?: Omit<AiPanelRequest, "nonce">,
    ): Promise<AiChatTurnSeed[]> => {
      if (
        explicitReq?.turnsVerified &&
        explicitReq.channelId === targetChannelId &&
        Array.isArray(explicitReq.recentTurns)
      ) {
        return explicitReq.recentTurns;
      }

      if (canReuseLocalChannelMessages(targetChannelId, channelMessagesOwnerId)) {
        return buildAiTurnsFromMessages(channelMessages);
      }

      if (!client || !user) return [];
      const fetched = await syncChannelHistory(client, targetChannelId, user.userId);
      return buildAiTurnsFromMessages(fetched.messages);
    },
    [channelMessages, channelMessagesOwnerId, client, user],
  );

  const executeSkill = useCallback(
    async (
      mode: "chat" | "summarize" | "chatToPost",
      inputText?: string,
      explicitReq?: Omit<AiPanelRequest, "nonce">,
    ) => {
      abortCtrlRef.current?.abort();
      const ctrl = new AbortController();
      abortCtrlRef.current = ctrl;
      setRunning(true);
      setErrorText("");
      setLastMode(mode);

      if (!client) {
        setRunning(false);
        setAnswer("请先登录后使用奇点 AI 实时能力。");
        setAnswerMeta("");
        return;
      }

      const targetChannel = resolveTargetAiTextChannel({
        channels: visibleChannels,
        activeChannelId,
        explicitChannelId: explicitReq?.channelId ?? lockedChannel?.id,
        explicitChannelName: explicitReq?.channelName ?? lockedChannel?.name,
        hubOpen,
      });

      if (targetChannel) {
        setLockedChannel(targetChannel);
      }

      const cmtyId = explicitReq?.cmtyId || (!hubOpen ? activeCosmosKey : "") || undefined;
      const channelId = targetChannel?.id || undefined;
      const channelLabel = targetChannel?.name || "当前频道";

      try {
        if (mode === "summarize" || mode === "chatToPost") {
          if (!targetChannel) {
            setRunning(false);
            setAnswer("请先进入具体的社群文字频道，再对该频道执行总结或聊转干货。");
            setAnswerMeta("");
            return;
          }

          const recentTurns = await resolveVerifiedChannelTurns(targetChannel.id, explicitReq);
          if (ctrl.signal.aborted) return;

          if (recentTurns.length === 0) {
            setRunning(false);
            setAnswer(
              mode === "chatToPost"
                ? `当前频道（#${channelLabel}）暂无可整理的文字聊天记录，先在频道里聊几句再来一键转干货吧。`
                : `当前频道（#${channelLabel}）暂无可总结的文字聊天记录。`,
            );
            setAnswerMeta(`#${channelLabel}`);
            return;
          }

          const scopedPrompt = buildScopedChannelSkillPrompt(mode, channelLabel, inputText);
          const res =
            mode === "summarize"
              ? await client.ai.summarizeChannel(
                  {
                    cmtyId,
                    channelId: targetChannel.id,
                    inputText: scopedPrompt,
                    recentTurns,
                  },
                  { signal: ctrl.signal },
                )
              : await client.ai.chatToPost(
                  {
                    cmtyId,
                    channelId: targetChannel.id,
                    inputText: scopedPrompt,
                    recentTurns,
                  },
                  { signal: ctrl.signal },
                );

          if (ctrl.signal.aborted) return;
          const text =
            res.fullText?.trim() ||
            res.segments?.map((s) => s.text).filter(Boolean).join("\n") ||
            "（AI 未返回文本内容）";
          setAnswer(text);
          const metaParts = [
            `#${channelLabel}`,
            res.personaName || persona?.name || "奇点 AI",
            res.costMs ? `${(res.costMs / 1000).toFixed(1)}s` : "",
          ].filter(Boolean);
          setAnswerMeta(metaParts.join(" · "));
          return;
        }

        // 普通问答：仅当本地消息明确归属当前目标频道时附带上下文，绝不夹带其他频道残留记录
        const chatTurns =
          targetChannel && canReuseLocalChannelMessages(targetChannel.id, channelMessagesOwnerId)
            ? buildAiTurnsFromMessages(channelMessages)
            : [];

        const res = await client.ai.chatReply(
          {
            cmtyId,
            channelId,
            inputText: inputText?.trim() || "你好",
            ...(chatTurns.length > 0 ? { recentTurns: chatTurns } : {}),
          },
          { signal: ctrl.signal },
        );

        if (ctrl.signal.aborted) return;
        const text =
          res.fullText?.trim() ||
          res.segments?.map((s) => s.text).filter(Boolean).join("\n") ||
          "（AI 未返回文本内容）";
        setAnswer(text);
        const metaParts = [
          targetChannel ? `#${targetChannel.name}` : "",
          res.personaName || persona?.name || "奇点 AI",
          res.costMs ? `${(res.costMs / 1000).toFixed(1)}s` : "",
        ].filter(Boolean);
        setAnswerMeta(metaParts.join(" · "));
      } catch (err) {
        if (ctrl.signal.aborted) return;
        const msg = err instanceof Error ? err.message : "AI 服务暂不可用，请稍后重试";
        setErrorText(msg);
      } finally {
        if (abortCtrlRef.current === ctrl) {
          abortCtrlRef.current = null;
          setRunning(false);
        }
      }
    },
    [
      client,
      visibleChannels,
      activeChannelId,
      lockedChannel,
      hubOpen,
      activeCosmosKey,
      resolveVerifiedChannelTurns,
      channelMessagesOwnerId,
      channelMessages,
      persona?.name,
    ],
  );

  // 打开面板时拉取当前生效 AI 人设（APP / CMTY / CHANNEL 继承解析）
  useEffect(() => {
    if (!open || !client) return;
    let cancelled = false;
    const targetChId = effectiveDisplayChannel?.id;
    void client.ai
      .getPersona({
        ...(!hubOpen && activeCosmosKey ? { cmtyId: activeCosmosKey } : {}),
        ...(targetChId ? { channelId: targetChId } : {}),
      })
      .then((p) => {
        if (!cancelled && p?.name) {
          setPersona({ name: p.name, bio: p.bio || "" });
        }
      })
      .catch(() => {
        /* 忽略未配置自定义人设 */
      });
    return () => {
      cancelled = true;
    };
  }, [open, client, hubOpen, activeCosmosKey, effectiveDisplayChannel?.id]);

  // 响应外部入口（如频道顶栏「AI 摘要」「聊转干货」）唤起并锁定该频道快照立即执行
  useEffect(() => {
    if (!aiRequest || !featureFlags.enableAi) return;
    setOpen(true);
    const reqSnapshot = aiRequest;
    setAiRequest(null);
    if (reqSnapshot.channelId && reqSnapshot.channelName) {
      setLockedChannel({ id: reqSnapshot.channelId, name: reqSnapshot.channelName });
    }
    void executeSkill(reqSnapshot.mode ?? "chat", reqSnapshot.prompt, reqSnapshot);
  }, [aiRequest, setAiRequest, executeSkill]);

  // 初始化光球位置
  useEffect(() => {
    if (!featureFlags.enableAi || typeof window === "undefined") return;
    let initial = getDefaultPos();
    try {
      const raw = window.localStorage.getItem(POS_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { side?: "left" | "right"; yRatio?: number };
        if (
          typeof saved.yRatio === "number" &&
          (saved.side === "left" || saved.side === "right")
        ) {
          const size = getOrbSize();
          const x = saved.side === "left" ? EDGE_MARGIN : window.innerWidth - size - EDGE_MARGIN;
          initial = clampPos(x, saved.yRatio * window.innerHeight);
        }
      }
    } catch {
      /* 忽略 storage 异常 */
    }
    setPos(initial);

    const onResize = () => {
      setPos((prev) => {
        if (!prev) return getDefaultPos();
        const size = getOrbSize();
        const stickRight = prev.x + size / 2 >= window.innerWidth / 2;
        const nextX = stickRight ? window.innerWidth - size - EDGE_MARGIN : EDGE_MARGIN;
        return clampPos(nextX, prev.y);
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 全局 ⌘K / Ctrl+K 快捷键唤起
  useEffect(() => {
    if (!featureFlags.enableAi) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!featureFlags.enableAi) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const current = pos ?? getDefaultPos();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: current.x,
      originY: current.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 5) {
      d.moved = true;
      setDragging(true);
    }
    if (d.moved) {
      setPos(clampPos(d.originX + dx, d.originY + dy));
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (d.moved) {
      suppressClickRef.current = true;
      setDragging(false);
      if (typeof window !== "undefined") {
        const size = getOrbSize();
        const current = clampPos(d.originX + (e.clientX - d.startX), d.originY + (e.clientY - d.startY));
        const side: "left" | "right" =
          current.x + size / 2 < window.innerWidth / 2 ? "left" : "right";
        const snappedX = side === "left" ? EDGE_MARGIN : window.innerWidth - size - EDGE_MARGIN;
        const snapped = clampPos(snappedX, current.y);
        setPos(snapped);
        try {
          window.localStorage.setItem(
            POS_STORAGE_KEY,
            JSON.stringify({
              side,
              yRatio: Math.min(1, Math.max(0, snapped.y / Math.max(1, window.innerHeight))),
            }),
          );
        } catch {
          /* 忽略持久化失败 */
        }
      }
    }
  };

  const handleClose = () => {
    stopInflight();
    setOpen(false);
  };

  const toggleMemory = async () => {
    if (memoryOpen) {
      setMemoryOpen(false);
      return;
    }
    setMemoryOpen(true);
    if (!client) return;
    setMemoryLoading(true);
    try {
      const list = await client.ai.getMyMemory();
      setMemories(
        (list ?? []).map((item) => ({
          memoryId: item.memoryId,
          summary: item.summary,
          updateTime: item.updateTime,
        })),
      );
    } catch (err) {
      setToast(err instanceof Error ? `读取记忆失败：${err.message}` : "读取 AI 记忆失败");
    } finally {
      setMemoryLoading(false);
    }
  };

  const handleClearMemory = async () => {
    if (!client) return;
    try {
      await client.ai.clearMyMemory();
      setMemories([]);
      setToast("已清空我的 AI 记忆");
    } catch (err) {
      setToast(err instanceof Error ? `清空失败：${err.message}` : "清空 AI 记忆失败");
    }
  };

  return (
    <>
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          setOpen(true);
        }}
        style={
          pos
            ? {
                left: `${pos.x}px`,
                top: `${pos.y}px`,
                right: "auto",
                bottom: "auto",
              }
            : undefined
        }
        aria-label="唤起奇点 AI 指令面板（⌘K，可拖动）"
        title="奇点 AI（⌘K，可拖动位置）"
        className={`misto-orb fixed z-30 flex h-11 w-11 touch-none select-none items-center justify-center rounded-full text-white shadow-lg md:h-12 md:w-12 ${
          pos ? "" : "right-3.5 bottom-[156px] md:right-6 md:bottom-28"
        } ${
          dragging
            ? "scale-105 cursor-grabbing opacity-90"
            : "cursor-grab transition-[left,top,transform] duration-200 ease-out hover:scale-105"
        }`}
      >
        <Sparkles className="pointer-events-none h-5 w-5" />
      </button>

      <Dialog
        open={open}
        onClose={handleClose}
        title={persona?.name ? `${persona.name} · AI 指令面板` : "奇点 AI 指令面板"}
        subtitle={
          persona?.bio || "随时总结频道讨论、聊转干货草稿或直接问答（快捷键 ⌘K）"
        }
        size="md"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            {client ? (
              <button
                type="button"
                onClick={() => void toggleMemory()}
                className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-[var(--e-muted)] transition hover:text-[var(--e-accent)]"
              >
                <Brain className="h-3.5 w-3.5" />
                <span>{memoryOpen ? "收起我的记忆" : "我的 AI 记忆"}</span>
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              {running && (
                <Button variant="glass" size="sm" onClick={stopInflight}>
                  <Square className="h-3 w-3" />
                  停止
                </Button>
              )}
              <Button variant="ghost" onClick={handleClose}>
                关闭
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3.5">
          {/* 当前绑定的目标频道上下文提示，杜绝隐式读取未知频道 */}
          {effectiveDisplayChannel ? (
            <div className="flex items-center justify-between rounded-[9px] border border-[var(--e-border)] bg-[var(--e-bg)]/70 px-3 py-1.5 text-[11.5px] text-[var(--e-muted)]">
              <span>当前关联文字频道</span>
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--e-ink)]">
                <Hash className="h-3 w-3 text-[var(--e-accent)]" />
                <span>{effectiveDisplayChannel.name}</span>
              </span>
            </div>
          ) : null}

          <div className="flex items-center gap-2 rounded-[10px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3">
            <Command className="h-4 w-4 text-[var(--e-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={running}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter" && query.trim() && !running) {
                  e.preventDefault();
                  const q = query.trim();
                  setQuery("");
                  void executeSkill("chat", q);
                }
              }}
              placeholder="输入问题或指令，回车调用奇点 AI…"
              className="h-10 flex-1 bg-transparent text-[13px] text-[var(--e-ink)] outline-none disabled:opacity-60"
            />
          </div>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <button
              type="button"
              disabled={running || !effectiveDisplayChannel}
              onClick={() => void executeSkill("summarize")}
              className="flex cursor-pointer items-center justify-between rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface)] px-3 py-2.5 text-left text-[12.5px] text-[var(--e-ink)] transition hover:border-[var(--e-accent)] hover:bg-[var(--e-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span className="truncate">
                {effectiveDisplayChannel
                  ? `总结 #${effectiveDisplayChannel.name} 讨论`
                  : "总结当前频道最近讨论"}
              </span>
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--e-accent)]" />
            </button>
            <button
              type="button"
              disabled={running || !effectiveDisplayChannel}
              onClick={() => void executeSkill("chatToPost")}
              className="flex cursor-pointer items-center justify-between rounded-[9px] border border-[var(--e-border)] bg-[var(--e-surface)] px-3 py-2.5 text-left text-[12.5px] text-[var(--e-ink)] transition hover:border-[var(--e-accent)] hover:bg-[var(--e-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span className="truncate">
                {effectiveDisplayChannel
                  ? `#${effectiveDisplayChannel.name} 转干货草稿`
                  : "精华讨论转干货草稿"}
              </span>
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--e-accent)]" />
            </button>
          </div>

          {running && (
            <div className="flex items-center gap-2 rounded-[12px] border border-[var(--e-ai-border)] [background:var(--e-ai-soft)] px-3.5 py-3 text-[12.5px] text-[var(--e-ink2)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--e-accent)]" />
              <span>
                {effectiveDisplayChannel && lastMode !== "chat"
                  ? `正在读取 #${effectiveDisplayChannel.name} 聊天记录并生成…`
                  : "奇点 AI 正在结合上下文思考中…"}
              </span>
            </div>
          )}

          {errorText && (
            <div className="rounded-[12px] border border-[var(--e-danger)]/25 bg-[var(--e-danger-soft)] px-3.5 py-2.5 text-[12px] text-[var(--e-danger)]">
              调用失败：{errorText}
            </div>
          )}

          {answer && !running && (
            <div className="space-y-2 rounded-[12px] border border-[var(--e-ai-border)] [background:var(--e-ai-soft)] p-3.5 text-[12.5px] leading-relaxed text-[var(--e-ink)]">
              <div className="max-h-60 overflow-y-auto whitespace-pre-wrap">{answer}</div>
              <div className="flex items-center justify-between border-t border-[var(--e-border)] pt-2 text-[11px] text-[var(--e-muted)]">
                <span>{answerMeta || "奇点 AI"}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(answer);
                      setToast("已复制 AI 生成内容");
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 hover:text-[var(--e-accent)]"
                  >
                    <Copy className="h-3 w-3" />
                    复制
                  </button>
                  {lastMode === "chatToPost" && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(answer);
                        if (effectiveDisplayChannel?.id) {
                          setActiveForumChannelId(effectiveDisplayChannel.id);
                        }
                        setSpaceTab("forum");
                        setOpen(false);
                        setToast("已复制草稿并切换至干货区，可直接粘贴发布");
                      }}
                      className="cursor-pointer font-medium text-[var(--e-accent)] hover:underline"
                    >
                      复制并去干货区 →
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {memoryOpen && (
            <div className="space-y-2 rounded-[12px] border border-[var(--e-border)] bg-[var(--e-subtle)] p-3 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--e-ink)]">我的 AI 记忆卡片</span>
                {memories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearMemory()}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[var(--e-danger)] hover:underline"
                  >
                    <Trash2 className="h-3 w-3" />
                    清空记忆
                  </button>
                )}
              </div>
              {memoryLoading ? (
                <div className="py-3 text-center text-[var(--e-muted)]">正在加载记忆…</div>
              ) : memories.length === 0 ? (
                <div className="py-3 text-center text-[var(--e-muted)]">暂无已记录的记忆卡片</div>
              ) : (
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {memories.map((m) => (
                    <div
                      key={m.memoryId}
                      className="rounded-lg bg-[var(--e-surface)] px-2.5 py-2 text-[11.5px] leading-relaxed text-[var(--e-ink2)]"
                    >
                      {m.summary}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
