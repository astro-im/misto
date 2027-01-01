"use client";
/** 1 对 1 实时音视频通话组件：@astro/sdk RTC 信令 + 本地打包的 TRTC/Agora/Zego 适配器，支持接听/拒绝/挂断/静音/开关摄像头、网络质量与通话计时。 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { notifPrefsAtom } from "@/shared/state/appAtoms";
import { playCallTone, startCallRingtone, stopCallRingtone } from "@/shared/lib/sound";
import {
  activeCallAtom,
  dmPeersAtom,
  toastAtom,
} from "@/features/cosmos/model/mistoStore";
import { getRoomCredential } from "../vendor/roomCredential";
import { createVendorRoom, type VendorRoom } from "../vendor/createVendorRoom";
import {
  callEndNotice,
  formatCallDuration,
  parseCallStatus,
  toCallKind,
} from "../model/callFlow";

const NETWORK_LABELS = {
  poor: "网络一般",
  bad: "网络较差",
  disconnected: "网络已断线",
} as const;

export function ActiveCallOverlay() {
  const { client, user } = useMistoSdk();
  const [activeCall, setActiveCall] = useAtom(activeCallAtom);
  const dmPeers = useAtomValue(dmPeersAtom);
  const setToast = useSetAtom(toastAtom);

  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [mediaState, setMediaState] = useState<"idle" | "connecting" | "live" | "fallback">("idle");
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [resumeAudioFn, setResumeAudioFn] = useState<(() => Promise<void>) | null>(null);
  const [remoteVideoReady, setRemoteVideoReady] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [mediaProvider, setMediaProvider] = useState("RTC");
  const [networkLevel, setNetworkLevel] = useState<"poor" | "bad" | "disconnected" | null>(null);
  const notifPrefs = useAtomValue(notifPrefsAtom);

  const roomRef = useRef<VendorRoom | null>(null);
  const localVideoRef = useRef<HTMLDivElement | null>(null);
  const remoteVideoRef = useRef<HTMLDivElement | null>(null);

  const isVideo = activeCall?.kind === "视频";
  const isConnected = activeCall?.status === "connected";
  const callId = activeCall?.callId;
  const peerId = activeCall?.peerId;
  // 媒体房间号以服务端下发的 roomId 为准；老版本回执没有 roomId 时沿用 callId。
  const roomId = activeCall?.roomId || activeCall?.callId;
  const peerDisplayName = activeCall
    ? dmPeers.find((peer) => peer.id === activeCall.peerId)?.name ||
      (activeCall.peerName && activeCall.peerName !== activeCall.peerId
        ? activeCall.peerName
        : "对方")
    : "";

  // 接通后计时：既是通话时长展示，也能直观确认信令已进入 connected。
  useEffect(() => {
    if (!isConnected) {
      setCallSeconds(0);
      return;
    }
    const startedAt = Date.now();
    setCallSeconds(0);
    const timer = window.setInterval(() => {
      setCallSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isConnected, callId]);

  // 主叫兜底轮询：极端情况下 s_call 推送丢失时，仍能在对方接听后进入通话。
  useEffect(() => {
    if (!client || !callId) return;
    if (activeCall?.direction !== "outgoing" || activeCall.status !== "ringing") return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void client.rtc
        .info(callId)
        .then((view) => {
          if (cancelled) return;
          const next = parseCallStatus(view.status);
          if (next === "ringing" || next === "unknown") return;
          if (next === "active") {
            setActiveCall((prev) =>
              prev && prev.callId === callId
                ? {
                    ...prev,
                    status: "connected",
                    roomId: view.roomId || prev.roomId,
                    kind: toCallKind(view.callType),
                  }
                : prev,
            );
            return;
          }
          setActiveCall((prev) => (prev && prev.callId === callId ? null : prev));
          setToast(callEndNotice(next, true) ?? "通话已结束");
        })
        .catch(() => {
          /* 单次状态查询失败不打断通话，等待下次轮询或推送 */
        });
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [client, callId, activeCall?.direction, activeCall?.status, setActiveCall, setToast]);

  // 通话响铃控制：来电播放专属和弦铃声，主叫等待播放柔和回铃音，接通/挂断立即停止并播确认音
  const prevCallStatusRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const status = activeCall?.status;
    const prevStatus = prevCallStatusRef.current;
    prevCallStatusRef.current = status;

    const soundAllowed = notifPrefs.soundEnabled && !notifPrefs.dnd;
    if (prevStatus === "ringing" && status === "connected") {
      stopCallRingtone();
      playCallTone("connected", soundAllowed);
      return;
    }

    if (status === "ringing" && activeCall?.direction) {
      const stop = startCallRingtone(
        activeCall.direction === "incoming" ? "incoming" : "outgoing",
        soundAllowed,
      );
      return () => stop();
    }

    stopCallRingtone();
  }, [
    activeCall?.callId,
    activeCall?.direction,
    activeCall?.status,
    notifPrefs.dnd,
    notifPrefs.soundEnabled,
  ]);

  // 通话进入 connected 状态后自动接入 RTC 音视频流
  const currentUserId = user?.userId ?? "";
  useEffect(() => {
    if (!isConnected || !client || !currentUserId || !roomId || !callId) return;
    const abort = new AbortController();
    let disposed = false;

    setMediaState("connecting");
    setMediaNotice(null);
    setResumeAudioFn(null);
    setRemoteVideoReady(false);
    setNetworkLevel(null);

    void (async () => {
      try {
        const credential = await getRoomCredential(client.rtc, roomId, isVideo, abort.signal);
        if (disposed) return;
        // 通道由后台 rtc_config 决定；适配器按 credential.channelType 选 TRTC/Agora/Zego。
        setMediaProvider(credential.channelType.trim().toUpperCase() || "RTC");
        const mediaRoom = await createVendorRoom(
          credential,
          currentUserId,
          {
            playbackBlocked: (resume) => setResumeAudioFn(() => resume),
            playbackFailed: () => setToast("远端音频播放受阻，请点击恢复声音"),
            participantsChanged: () => {},
          },
          abort.signal,
          {
            peerId: peerId || "",
            video: isVideo,
            localView: localVideoRef.current,
            remoteView: remoteVideoRef.current,
            remoteTrack: (kind, available) => {
              if (kind === "video") setRemoteVideoReady(available);
            },
            onError: () => {
              if (!disposed) setToast("通话连接波动，请检查网络或设备权限");
            },
            networkQuality: (level) => {
              if (!disposed) setNetworkLevel(level === "poor" || level === "bad" || level === "disconnected" ? level : null);
            },
          },
        );
        if (disposed) {
          await mediaRoom.leave().catch(() => {});
          return;
        }
        roomRef.current = mediaRoom;
        await mediaRoom.setPublishing(true).catch(() => {});
        setMicOn(true);
        if (isVideo) {
          await mediaRoom.setCamera?.(true).catch(() => {});
          setCamOn(true);
        }
        setMediaState("live");
      } catch (err) {
        if (abort.signal.aborted || disposed) return;
        const msg = err instanceof Error ? err.message : String(err);
        setMediaState("fallback");
        if (msg.includes("rtc_config") || msg.includes("current_channel") || msg.includes("9009010")) {
          setMediaNotice("信令已接通；媒体通道未配置或不可用，请检查后台 RTC 配置");
        } else {
          setMediaNotice(`媒体未接通：${msg}`);
        }
      }
    })();

    return () => {
      disposed = true;
      abort.abort();
      const r = roomRef.current;
      roomRef.current = null;
      if (r) void r.leave().catch(() => {});
      setMediaState("idle");
      setMediaNotice(null);
      setResumeAudioFn(null);
      setRemoteVideoReady(false);
      setNetworkLevel(null);
      setMediaProvider("RTC");
    };
  }, [isConnected, client, currentUserId, callId, roomId, peerId, isVideo, setToast]);

  if (!activeCall || typeof document === "undefined") return null;

  const isIncomingRinging =
    activeCall.direction === "incoming" && activeCall.status === "ringing";

  const callTitle = isIncomingRinging
    ? `收到 ${peerDisplayName} 的${activeCall.kind}通话邀请`
    : activeCall.status === "ringing"
      ? `正在呼叫 ${peerDisplayName}…`
      : `与 ${peerDisplayName} 通话中`;

  const handleHangup = async () => {
    stopCallRingtone();
    if (notifPrefs.soundEnabled && !notifPrefs.dnd) {
      playCallTone("ended", true);
    }
    const r = roomRef.current;
    roomRef.current = null;
    if (r) await r.leave().catch(() => {});

    if (client && activeCall.callId) {
      try {
        if (isIncomingRinging) {
          await client.rtc.reject(activeCall.callId);
        } else if (activeCall.direction === "outgoing" && activeCall.status === "ringing") {
          await client.rtc.cancel(activeCall.callId);
        } else {
          await client.rtc.hangup(activeCall.callId);
        }
      } catch {
        /* 对端已挂断时静默清理本地通话条 */
      }
    }
    setActiveCall(null);
    setToast(
      isIncomingRinging
        ? "已拒绝来电"
        : activeCall.direction === "outgoing" && activeCall.status === "ringing"
          ? "已取消呼叫"
          : "通话已结束",
    );
  };

  const handleToggleMic = async () => {
    const next = !micOn;
    try {
      await roomRef.current?.setPublishing(next);
      setMicOn(next);
    } catch (err) {
      setToast(err instanceof Error ? `麦克风切换失败：${err.message}` : "麦克风切换失败");
    }
  };

  const handleToggleCam = async () => {
    const next = !camOn;
    try {
      await roomRef.current?.setCamera?.(next);
      setCamOn(next);
    } catch (err) {
      setToast(err instanceof Error ? `摄像头切换失败：${err.message}` : "摄像头切换失败");
    }
  };

  // 以浮层渲染到 body：单聊抽屉（z-60）打开时仍能接听/挂断，不被遮罩盖住。
  return createPortal(
    <section
      role="dialog"
      aria-label={`1 对 1 ${activeCall.kind}通话`}
      className="fixed left-3 right-3 top-[62px] z-[96] mx-auto max-h-[calc(100dvh-80px)] max-w-[540px] overflow-y-auto rounded-[16px] border border-[var(--e-border)] bg-[var(--e-surface-solid)] p-3 text-[12.5px] shadow-[0_18px_48px_rgba(15,23,42,0.28)] backdrop-blur-xl md:left-1/2 md:right-auto md:top-[72px] md:-translate-x-1/2"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--e-online)] opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--e-online)]" />
            </span>
            <span className="truncate font-semibold text-[var(--e-ink)]">{callTitle}</span>
          </div>
          <div className="mt-1 flex items-center gap-2 pl-4 text-[11px] text-[var(--e-muted)]">
            <span>{activeCall.kind}通话</span>
            {isConnected && (
              <span className="tabular-nums font-medium text-[var(--e-ink2)]">
                {formatCallDuration(callSeconds)}
              </span>
            )}
            {mediaState === "live" && (
              <span className="font-semibold text-[var(--e-success)]">{mediaProvider} 已连接</span>
            )}
            {mediaState === "connecting" && <span>正在连接媒体…</span>}
            {mediaState === "fallback" && <span>媒体未接通</span>}
            {networkLevel && (
              <span
                className={
                  networkLevel === "disconnected"
                    ? "font-semibold text-[var(--e-danger)]"
                    : "text-[var(--e-amber)]"
                }
              >
                {NETWORK_LABELS[networkLevel]}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          {resumeAudioFn && (
            <Button
              variant="primary"
              size="sm"
              onClick={async () => {
                await resumeAudioFn().catch(() => {});
                setResumeAudioFn(null);
              }}
            >
              <Volume2 className="h-3.5 w-3.5" />
              恢复声音
            </Button>
          )}
          {isConnected && (
            <>
              <Button variant={micOn ? "glass" : "soft"} size="sm" onClick={() => void handleToggleMic()}>
                {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                <span>{micOn ? "静音" : "开麦"}</span>
              </Button>
              {isVideo && (
                <Button variant={camOn ? "glass" : "soft"} size="sm" onClick={() => void handleToggleCam()}>
                  {camOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
                  <span>{camOn ? "关摄像头" : "开摄像头"}</span>
                </Button>
              )}
            </>
          )}
          {isIncomingRinging && (
            <Button
              variant="primary"
              size="sm"
              onClick={async () => {
                if (!client || !activeCall.callId) {
                  setToast("尚未连接服务器，无法接听");
                  return;
                }
                try {
                  const view = await client.rtc.accept(activeCall.callId);
                  setActiveCall((prev) =>
                    prev
                      ? {
                          ...prev,
                          status: "connected",
                          roomId: view.roomId || prev.roomId,
                          kind: toCallKind(view.callType),
                        }
                      : null,
                  );
                } catch (err) {
                  setToast(err instanceof Error ? `接听失败：${err.message}` : "接听失败");
                }
              }}
            >
              <Phone className="h-3.5 w-3.5" />
              接听
            </Button>
          )}
          <Button variant="danger" size="sm" onClick={() => void handleHangup()}>
            <PhoneOff className="h-3.5 w-3.5" />
            {isIncomingRinging ? "拒绝" : "挂断"}
          </Button>
        </div>
      </div>

      {mediaNotice && (
        <div className="mt-2 rounded-[8px] bg-[var(--e-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--e-ink2)]">
          {mediaNotice}
        </div>
      )}

      {/* 1v1 视频画面：远端大画面 + 本地画中画（厂商 remoteView / localView） */}
      {isConnected && isVideo && (
        <div className="relative mt-2.5 aspect-video overflow-hidden rounded-[12px] bg-slate-900">
          <div ref={remoteVideoRef} className="h-full w-full" />
          {!remoteVideoReady && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11.5px] text-white/75">
              等待 {peerDisplayName} 视频画面…
            </div>
          )}
          <div className="absolute bottom-2 right-2 h-20 w-28 overflow-hidden rounded-[8px] border border-white/25 bg-black/40 shadow-lg sm:h-24 sm:w-36">
            <div ref={localVideoRef} className="h-full w-full" />
            <span className="pointer-events-none absolute bottom-1 left-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
              我
            </span>
          </div>
        </div>
      )}
    </section>,
    document.body,
  );
}
