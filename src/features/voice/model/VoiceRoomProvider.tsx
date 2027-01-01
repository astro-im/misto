"use client";
/** 壳体级语音房会话上下文：切换标签/频道/社群时保持语音房连接与 RTC 音轨不中断。 */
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
import { useSetAtom } from "jotai";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { resolveUserProfiles } from "@/adapters/sdk/mistoSdkSync";
import { toastAtom } from "@/features/cosmos/model/mistoStore";
import { getRoomCredential } from "../vendor/roomCredential";
import { createVendorRoom, type VendorRoom } from "../vendor/createVendorRoom";

export interface JoinedVoiceRoom {
  channelId: string;
  channelName: string;
  cosmosKey: string;
  cosmosName: string;
  description?: string;
}

export interface AudioInputOption {
  deviceId: string;
  label: string;
}

interface VoiceRoomContextValue {
  joinedRoom: JoinedVoiceRoom | null;
  joining: boolean;
  publishing: boolean;
  rtcProvider: string | null;
  mediaNotice: string | null;
  resumeAudioFn: (() => Promise<void>) | null;
  joinedOnlineUserIds: string[];
  joinedProfiles: Record<string, { nickname: string; avatar?: string }>;
  speakingLevels: Record<string, number>;
  audioInputs: AudioInputOption[];
  selectedMicId: string;
  mutedUserIds: Record<string, boolean>;
  joinRoom: (target: JoinedVoiceRoom) => Promise<void>;
  leaveRoom: () => Promise<void>;
  toggleMicrophone: () => Promise<void>;
  selectMicrophone: (deviceId: string) => Promise<void>;
  muteParticipant: (targetUserId: string, targetName: string, mute?: boolean) => Promise<void>;
  resumeAudio: () => Promise<void>;
  refreshJoinedRoster: () => Promise<void>;
}

const VoiceRoomContext = createContext<VoiceRoomContextValue | null>(null);

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function formatVoiceUnavailableReason(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes("rtc_config") ||
    msg.includes("current_channel") ||
    msg.includes("9009010") ||
    msg.includes("Invalid room credential") ||
    msg.includes("Unsupported RTC provider")
  ) {
    return "语音房暂不可用：服务端尚未配置音视频通道（RTC），完成后台配置后即可实时连麦。";
  }
  return `语音房暂不可用：${msg}`;
}

export function VoiceRoomProvider({ children }: { children: ReactNode }) {
  const { client, user } = useMistoSdk();
  const setToast = useSetAtom(toastAtom);

  const [joinedRoom, setJoinedRoom] = useState<JoinedVoiceRoom | null>(null);
  const [joining, setJoining] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [rtcProvider, setRtcProvider] = useState<string | null>(null);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [resumeAudioFn, setResumeAudioFn] = useState<(() => Promise<void>) | null>(null);
  const [joinedOnlineUserIds, setJoinedOnlineUserIds] = useState<string[]>([]);
  const [joinedProfiles, setJoinedProfiles] = useState<
    Record<string, { nickname: string; avatar?: string }>
  >({});
  const [speakingLevels, setSpeakingLevels] = useState<Record<string, number>>({});
  const [audioInputs, setAudioInputs] = useState<AudioInputOption[]>([]);
  const [selectedMicId, setSelectedMicId] = useState("");
  const [mutedUserIds, setMutedUserIds] = useState<Record<string, boolean>>({});

  const vendorRoomRef = useRef<VendorRoom | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const joinedRoomRef = useRef<JoinedVoiceRoom | null>(null);
  const joinEpochRef = useRef(0);
  const clientRef = useRef(client);
  clientRef.current = client;

  const refreshAudioInputs = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices
        .filter((d) => d.kind === "audioinput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label?.trim() || `麦克风 ${idx + 1}`,
        }));
      setAudioInputs(mics);
    } catch {
      /* 忽略枚举设备失败 */
    }
  }, []);

  useEffect(() => {
    if (!joinedRoom) return;
    void refreshAudioInputs();
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    const onChange = () => void refreshAudioInputs();
    md?.addEventListener?.("devicechange", onChange);
    return () => {
      md?.removeEventListener?.("devicechange", onChange);
    };
  }, [joinedRoom, refreshAudioInputs]);

  const fetchRoster = useCallback(
    async (channelId: string) => {
      const c = clientRef.current;
      if (!c || !channelId) return;
      try {
        const res = await c.cmch.getOnlineUsers(channelId);
        const ids = res.userIds ?? [];
        if (joinedRoomRef.current?.channelId !== channelId) return;
        setJoinedOnlineUserIds(ids);
        if (ids.length > 0) {
          const map = await resolveUserProfiles(c, ids);
          if (joinedRoomRef.current?.channelId !== channelId) return;
          setJoinedProfiles(Object.fromEntries(map.entries()));
        }
      } catch {
        /* 轮询失败时保留上一帧在线名单 */
      }
    },
    [],
  );

  const refreshJoinedRoster = useCallback(async () => {
    const chId = joinedRoomRef.current?.channelId;
    if (chId) {
      await fetchRoster(chId);
    }
  }, [fetchRoster]);

  // 进房后每 8 秒刷新一次在房成员，确保浮窗与语音房视图人数实时同步
  useEffect(() => {
    if (!joinedRoom?.channelId) return;
    const chId = joinedRoom.channelId;
    void fetchRoster(chId);
    const timer = window.setInterval(() => {
      void fetchRoster(chId);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [joinedRoom?.channelId, fetchRoster]);

  // 全局监听管理员强制闭麦推送 voice:muteOthers（即使已切去其他页面也生效）
  const currentUserId = user?.userId ?? "";
  useEffect(() => {
    if (!client || !currentUserId) return;
    const handler = (evt: { channelId: string; userId: string; muted: boolean }) => {
      if (evt.channelId !== joinedRoomRef.current?.channelId) return;
      if (evt.userId === currentUserId && evt.muted) {
        setPublishing(false);
        void vendorRoomRef.current?.setPublishing(false).catch(() => {});
        setToast("管理员已将你的麦克风静音");
      }
    };
    client.cmch.on("voice:muteOthers", handler);
    return () => {
      client.cmch.off("voice:muteOthers", handler);
    };
  }, [client, currentUserId, setToast]);

  const leaveRoom = useCallback(async () => {
    joinEpochRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;

    const prevCh = joinedRoomRef.current?.channelId ?? null;
    joinedRoomRef.current = null;
    setJoinedRoom(null);
    setJoining(false);
    setPublishing(false);
    setRtcProvider(null);
    setMediaNotice(null);
    setResumeAudioFn(null);
    setJoinedOnlineUserIds([]);
    setSpeakingLevels({});
    setMutedUserIds({});

    const room = vendorRoomRef.current;
    vendorRoomRef.current = null;
    if (room) {
      await room.leave().catch(() => {});
    }

    const c = clientRef.current;
    if (c && prevCh) {
      await c.cmch.leaveChannel(prevCh).catch(() => {});
    }
  }, []);

  // 退出登录时自动离开语音房
  useEffect(() => {
    if (!user && joinedRoomRef.current) {
      void leaveRoom();
    }
  }, [user, leaveRoom]);

  // 壳体卸载（离开应用/关闭标签页）时释放麦克风与信令房间
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      const room = vendorRoomRef.current;
      vendorRoomRef.current = null;
      if (room) void room.leave().catch(() => {});
      const prevCh = joinedRoomRef.current?.channelId ?? null;
      joinedRoomRef.current = null;
      const c = clientRef.current;
      if (c && prevCh) void c.cmch.leaveChannel(prevCh).catch(() => {});
    };
  }, []);

  const joinRoom = useCallback(
    async (target: JoinedVoiceRoom) => {
      const c = clientRef.current;
      if (!c || !user || !target.channelId || joining) return;
      if (joinedRoomRef.current?.channelId === target.channelId) return;
      if (joinedRoomRef.current) {
        await leaveRoom();
      }
      const epoch = ++joinEpochRef.current;
      setJoining(true);
      setMediaNotice(null);
      setResumeAudioFn(null);

      const abort = new AbortController();
      abortRef.current = abort;

      try {
        // 1. 先校验服务端 RTC 凭证（带超时），未配置或不可用时直接拦住，绝不假装已进房
        const credential = await withTimeout(
          getRoomCredential(c.rtc, target.channelId, false, abort.signal),
          8000,
          "获取音视频凭证超时，服务端可能未开启 RTC 服务",
        );
        if (abort.signal.aborted || joinEpochRef.current !== epoch) return;

        // 2. 建立真实 RTC 音频连接（带超时）
        const mediaRoom = await withTimeout(
          createVendorRoom(
            credential,
            user.userId,
            {
              playbackBlocked: (resume) => setResumeAudioFn(() => resume),
              playbackFailed: () => setToast("远端音频播放受阻，请检查浏览器音频权限"),
              participantsChanged: () => void fetchRoster(target.channelId),
              audioVolume: (levels) => setSpeakingLevels(levels),
            },
            abort.signal,
          ),
          12000,
          "音视频媒体连接超时，请检查网络或服务端 RTC 配置",
        );
        if (abort.signal.aborted || joinEpochRef.current !== epoch) {
          void mediaRoom.leave().catch(() => {});
          return;
        }

        // 3. 媒体连接就绪后再进入 IM 语音频道信令，失败则回滚媒体连接
        try {
          await c.cmch.enterChannel(target.channelId);
        } catch (enterErr) {
          void mediaRoom.leave().catch(() => {});
          throw enterErr;
        }
        if (abort.signal.aborted || joinEpochRef.current !== epoch) {
          void mediaRoom.leave().catch(() => {});
          void c.cmch.leaveChannel(target.channelId).catch(() => {});
          return;
        }

        vendorRoomRef.current = mediaRoom;
        joinedRoomRef.current = target;
        setJoinedRoom(target);
        setRtcProvider(credential.channelType.toUpperCase());
        void fetchRoster(target.channelId);
        setToast(`已进入语音房（${credential.channelType.toUpperCase()} 实时音频已连接）`);
      } catch (err) {
        if (abort.signal.aborted || joinEpochRef.current !== epoch) return;
        const reason = formatVoiceUnavailableReason(err);
        setMediaNotice(reason);
        setToast("语音房暂不可用");
      } finally {
        if (joinEpochRef.current === epoch) {
          setJoining(false);
        }
      }
    },
    [user, joining, leaveRoom, fetchRoster, setToast],
  );

  const toggleMicrophone = useCallback(async () => {
    const c = clientRef.current;
    const chId = joinedRoomRef.current?.channelId;
    if (!c || !chId) return;
    const next = !publishing;
    try {
      if (next) {
        await c.cmch.speak(chId);
      }
      if (vendorRoomRef.current) {
        await vendorRoomRef.current.setPublishing(next, selectedMicId || undefined);
      }
      setPublishing(next);
      if (next) {
        void refreshAudioInputs();
      }
      setToast(next ? "已开启麦克风发言" : "已静音麦克风");
    } catch (err) {
      setToast(err instanceof Error ? `麦克风切换失败：${err.message}` : "麦克风切换失败");
    }
  }, [publishing, selectedMicId, refreshAudioInputs, setToast]);

  const selectMicrophone = useCallback(
    async (deviceId: string) => {
      setSelectedMicId(deviceId);
      try {
        if (vendorRoomRef.current?.setInputDevice) {
          await vendorRoomRef.current.setInputDevice(deviceId);
        }
        const label = audioInputs.find((d) => d.deviceId === deviceId)?.label;
        setToast(label ? `已切换麦克风：${label}` : "已切换麦克风");
      } catch (err) {
        setToast(err instanceof Error ? `切换麦克风失败：${err.message}` : "切换麦克风失败");
      }
    },
    [audioInputs, setToast],
  );

  const muteParticipant = useCallback(
    async (targetUserId: string, targetName: string, mute?: boolean) => {
      const c = clientRef.current;
      const chId = joinedRoomRef.current?.channelId;
      if (!c || !chId) return;
      const nextMute = mute ?? !mutedUserIds[targetUserId];
      try {
        await c.cmch.muteOthers(chId, targetUserId, nextMute);
        setMutedUserIds((prev) => ({ ...prev, [targetUserId]: nextMute }));
        setToast(nextMute ? `已将 ${targetName} 静音` : `已为 ${targetName} 解除静音`);
      } catch (err) {
        setToast(err instanceof Error ? `控麦操作失败：${err.message}` : "控麦操作失败");
      }
    },
    [mutedUserIds, setToast],
  );

  const resumeAudio = useCallback(async () => {
    if (!resumeAudioFn) return;
    await resumeAudioFn().catch(() => {});
    setResumeAudioFn(null);
  }, [resumeAudioFn]);

  const value = useMemo<VoiceRoomContextValue>(
    () => ({
      joinedRoom,
      joining,
      publishing,
      rtcProvider,
      mediaNotice,
      resumeAudioFn,
      joinedOnlineUserIds,
      joinedProfiles,
      speakingLevels,
      audioInputs,
      selectedMicId,
      mutedUserIds,
      joinRoom,
      leaveRoom,
      toggleMicrophone,
      selectMicrophone,
      muteParticipant,
      resumeAudio,
      refreshJoinedRoster,
    }),
    [
      joinedRoom,
      joining,
      publishing,
      rtcProvider,
      mediaNotice,
      resumeAudioFn,
      joinedOnlineUserIds,
      joinedProfiles,
      speakingLevels,
      audioInputs,
      selectedMicId,
      mutedUserIds,
      joinRoom,
      leaveRoom,
      toggleMicrophone,
      selectMicrophone,
      muteParticipant,
      resumeAudio,
      refreshJoinedRoster,
    ],
  );

  return <VoiceRoomContext.Provider value={value}>{children}</VoiceRoomContext.Provider>;
}

export function useVoiceRoom() {
  const ctx = useContext(VoiceRoomContext);
  if (!ctx) {
    throw new Error("useVoiceRoom must be used within VoiceRoomProvider");
  }
  return ctx;
}
