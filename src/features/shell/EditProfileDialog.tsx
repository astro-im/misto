"use client";
/** 编辑个人资料弹窗：支持上传头像、昵称、个性签名、性别与地区，保存后即时同步全站状态。 */
import { useEffect, useRef, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import { Camera, Check, Copy, Loader2, MapPin, RotateCcw } from "lucide-react";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { bridgeUpdateProfile, bridgeUploadAvatar } from "@/adapters/sdk/mistoBridge";
import { profileInfoAtom, toastAtom } from "@/features/cosmos/model/mistoStore";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { MistoAvatar } from "@/shared/ui/MistoAvatar";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";

const MAX_AVATAR_BYTES = 20 * 1024 * 1024;
const MAX_NICKNAME_LEN = 32;
const MAX_SIGNATURE_LEN = 120;
const MAX_REGION_LEN = 64;

export type SexOption = "0" | "1" | "2";

export function formatSexLabel(sex?: number): string {
  if (sex === 1) return "男";
  if (sex === 2) return "女";
  return "";
}

interface EditProfileDialogProps {
  open: boolean;
  onClose: () => void;
}

export function EditProfileDialog({ open, onClose }: EditProfileDialogProps) {
  const { client, user, patchUserProfile } = useMistoSdk();
  const [profile, setProfile] = useAtom(profileInfoAtom);
  const setToast = useSetAtom(toastAtom);

  const [nickname, setNickname] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [localAvatarPreview, setLocalAvatarPreview] = useState("");
  const [signature, setSignature] = useState("");
  const [sex, setSex] = useState<SexOption>("0");
  const [region, setRegion] = useState("");

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const dirtyFieldsRef = useRef<Set<string>>(new Set());
  const userRef = useRef(user);
  userRef.current = user;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const currentUserId = user?.userId ?? "";

  const revokePreviewUrls = () => {
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current = [];
  };

  useEffect(() => {
    return () => {
      revokePreviewUrls();
    };
  }, []);

  // 打开弹窗时用当前状态初始化草稿，并静默拉取一次服务端最新资料补齐字段
  useEffect(() => {
    if (!open) return;
    dirtyFieldsRef.current.clear();
    revokePreviewUrls();
    setLocalAvatarPreview("");
    setErrorMsg("");
    setUploadingAvatar(false);
    setSaving(false);

    const initUser = userRef.current;
    const initProfile = profileRef.current;
    const initName = initUser?.nickname || initProfile.name || "";
    const initAvatar = initUser?.avatar ?? initProfile.avatar ?? "";
    const initBio = initUser?.signature ?? initProfile.bio ?? "";
    const initSex = typeof initUser?.sex === "number" ? initUser.sex : (initProfile.sex ?? 0);
    const initRegion = initUser?.region ?? initProfile.region ?? "";

    setNickname(initName);
    setAvatarUrl(initAvatar);
    setSignature(initBio);
    setSex(initSex === 1 || initSex === 2 ? (String(initSex) as SexOption) : "0");
    setRegion(initRegion);

    if (!client || !currentUserId) return;
    let cancelled = false;
    void client.user
      .getProfile(currentUserId)
      .then((latest) => {
        if (cancelled || !latest) return;
        const dirty = dirtyFieldsRef.current;
        if (!dirty.has("nickname") && latest.nickname?.trim()) {
          setNickname(latest.nickname.trim());
        }
        if (!dirty.has("avatar") && typeof latest.avatar === "string") {
          setAvatarUrl(latest.avatar.trim());
        }
        if (!dirty.has("signature") && typeof latest.signature === "string") {
          setSignature(latest.signature);
        }
        if (!dirty.has("sex") && typeof latest.sex === "number") {
          setSex(latest.sex === 1 || latest.sex === 2 ? String(latest.sex) as SexOption : "0");
        }
        if (!dirty.has("region") && typeof latest.region === "string") {
          setRegion(latest.region);
        }
      })
      .catch(() => {
        /* 拉取失败时继续使用本地已有资料 */
      });

    return () => {
      cancelled = true;
    };
  }, [open, client, currentUserId]);

  const handleSelectAvatar = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg("");
    if (!file.type.startsWith("image/")) {
      setErrorMsg("请选择 PNG、JPG、WebP 或 GIF 格式的图片");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setErrorMsg("头像图片大小不能超过 20MB");
      return;
    }

    const preview = URL.createObjectURL(file);
    objectUrlsRef.current.push(preview);
    dirtyFieldsRef.current.add("avatar");
    setLocalAvatarPreview(preview);

    if (!client) {
      setAvatarUrl(preview);
      return;
    }

    setUploadingAvatar(true);
    try {
      const uploadedUrl = await bridgeUploadAvatar(client, file);
      setAvatarUrl(uploadedUrl);
    } catch (err) {
      setLocalAvatarPreview("");
      setErrorMsg(err instanceof Error ? `头像上传失败：${err.message}` : "头像上传失败");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async () => {
    if (saving || uploadingAvatar) return;
    const trimmedName = nickname.trim();
    if (!trimmedName) {
      setErrorMsg("昵称不能为空");
      return;
    }
    setSaving(true);
    setErrorMsg("");
    try {
      const nextSex = Number(sex);
      const trimmedSignature = signature.trim();
      const trimmedRegion = region.trim();
      const trimmedAvatar = avatarUrl.trim();

      const saved = await bridgeUpdateProfile(client, {
        nickname: trimmedName,
        avatar: trimmedAvatar,
        signature: trimmedSignature,
        sex: nextSex,
        region: trimmedRegion,
      });

      const finalName = saved.nickname?.trim() || trimmedName;
      const finalAvatar = saved.avatar !== undefined ? saved.avatar.trim() : trimmedAvatar;
      const finalSignature =
        saved.signature !== undefined ? saved.signature : trimmedSignature;
      const finalSex = typeof saved.sex === "number" ? saved.sex : nextSex;
      const finalRegion = saved.region !== undefined ? saved.region : trimmedRegion;

      patchUserProfile({
        nickname: finalName,
        avatar: finalAvatar,
        signature: finalSignature,
        sex: finalSex,
        region: finalRegion,
      });
      setProfile({
        name: finalName,
        bio: finalSignature,
        avatar: finalAvatar,
        sex: finalSex,
        region: finalRegion,
      });

      setToast("个人资料已更新");
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? `资料保存失败：${err.message}` : "资料保存失败");
    } finally {
      setSaving(false);
    }
  };

  const displayAvatarSrc = localAvatarPreview || avatarUrl || undefined;
  const fallbackLetter = Array.from((nickname.trim() || user?.userId || "M"))[0] || "M";

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="编辑个人资料"
      subtitle="更新头像与公开展示信息，保存后全站即时生效"
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleSave()}
            disabled={saving || uploadingAvatar || !nickname.trim()}
          >
            {saving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                保存中…
              </>
            ) : (
              <>
                <Check className="h-3.5 w-3.5" />
                保存
              </>
            )}
          </Button>
        </>
      }
    >
      {/* 头像上传与账号 ID 摘要 */}
      <div className="flex items-center gap-4 rounded-[12px] border border-[var(--e-border)] bg-[var(--e-subtle)]/65 p-3.5">
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingAvatar || saving}
            aria-label="更换头像"
            className="group relative block h-16 w-16 cursor-pointer overflow-hidden rounded-full ring-2 ring-[var(--e-surface)] shadow-sm transition hover:brightness-95 disabled:cursor-not-allowed"
          >
            <MistoAvatar
              src={displayAvatarSrc}
              fallback={fallbackLetter}
              alt={nickname || "我的头像"}
              className="h-16 w-16 rounded-full text-[20px]"
            />
            <span
              className={`absolute inset-0 flex items-center justify-center rounded-full bg-black/40 text-white transition ${
                uploadingAvatar ? "opacity-100" : "opacity-0 group-hover:opacity-100"
              }`}
            >
              {uploadingAvatar ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Camera className="h-5 w-5" />
              )}
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void handleSelectAvatar(file);
            }}
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="soft"
              size="sm"
              disabled={uploadingAvatar || saving}
              onClick={() => fileInputRef.current?.click()}
            >
              <Camera className="h-3.5 w-3.5" />
              {uploadingAvatar ? "上传中…" : "更换头像"}
            </Button>
            {(avatarUrl || localAvatarPreview) && (
              <Button
                variant="ghost"
                size="sm"
                disabled={uploadingAvatar || saving}
                onClick={() => {
                  dirtyFieldsRef.current.add("avatar");
                  setLocalAvatarPreview("");
                  setAvatarUrl("");
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认
              </Button>
            )}
          </div>
          <p className="text-[11.5px] text-[var(--e-muted)]">
            支持 PNG、JPG、WebP、GIF，建议正方形图片
          </p>
          {user?.userId && (
            <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--e-muted)]">
              <span className="truncate font-mono">ID: {user.userId}</span>
              <button
                type="button"
                aria-label="复制账号 ID"
                onClick={() => {
                  void navigator.clipboard?.writeText(user.userId);
                  setToast("已复制账号 ID");
                }}
                className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--e-muted)] transition hover:bg-[var(--e-hover)] hover:text-[var(--e-ink)]"
              >
                <Copy className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 昵称 */}
      <label className="block">
        <div className="mb-1.5 flex items-center justify-between text-[12px]">
          <span className="font-medium text-[var(--e-ink-secondary)]">
            昵称 <span className="text-[var(--e-danger)]">*</span>
          </span>
          <span className="tabular-nums text-[11px] text-[var(--e-muted)]">
            {nickname.length}/{MAX_NICKNAME_LEN}
          </span>
        </div>
        <input
          value={nickname}
          maxLength={MAX_NICKNAME_LEN}
          placeholder="输入你在社群中的展示昵称"
          onChange={(e) => {
            dirtyFieldsRef.current.add("nickname");
            setNickname(e.target.value);
            if (errorMsg) setErrorMsg("");
          }}
          className="h-[38px] w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3 text-[13px] text-[var(--e-ink)] outline-none transition focus:border-[var(--e-accent)] focus:ring-2 focus:ring-[var(--e-accent)]/15"
        />
      </label>

      {/* 个性签名 */}
      <label className="block">
        <div className="mb-1.5 flex items-center justify-between text-[12px]">
          <span className="font-medium text-[var(--e-ink-secondary)]">个性签名</span>
          <span className="tabular-nums text-[11px] text-[var(--e-muted)]">
            {signature.length}/{MAX_SIGNATURE_LEN}
          </span>
        </div>
        <textarea
          rows={3}
          value={signature}
          maxLength={MAX_SIGNATURE_LEN}
          placeholder="一句话介绍你的兴趣、方向或近况"
          onChange={(e) => {
            dirtyFieldsRef.current.add("signature");
            setSignature(e.target.value);
          }}
          className="w-full resize-none rounded-[9px] border border-[var(--e-border)] bg-[var(--e-subtle)] px-3 py-2 text-[13px] leading-relaxed text-[var(--e-ink)] outline-none transition focus:border-[var(--e-accent)] focus:ring-2 focus:ring-[var(--e-accent)]/15"
        />
      </label>

      {/* 性别与地区 */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <div>
          <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-ink-secondary)]">
            性别
          </span>
          <SegmentedControl
            value={sex}
            onChange={(val) => {
              dirtyFieldsRef.current.add("sex");
              setSex(val);
            }}
            options={[
              { value: "0", label: "保密" },
              { value: "1", label: "男" },
              { value: "2", label: "女" },
            ]}
            className="w-full [&>button]:flex-1"
          />
        </div>

        <label className="block">
          <span className="mb-1.5 block text-[12px] font-medium text-[var(--e-ink-secondary)]">
            地区
          </span>
          <div className="relative">
            <MapPin className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--e-muted)]" />
            <input
              value={region}
              maxLength={MAX_REGION_LEN}
              placeholder="例如：上海、北京"
              onChange={(e) => {
                dirtyFieldsRef.current.add("region");
                setRegion(e.target.value);
              }}
              className="h-[38px] w-full rounded-[9px] border border-[var(--e-border)] bg-[var(--e-subtle)] pr-3 pl-8 text-[13px] text-[var(--e-ink)] outline-none transition focus:border-[var(--e-accent)] focus:ring-2 focus:ring-[var(--e-accent)]/15"
            />
          </div>
        </label>
      </div>

      {errorMsg && (
        <p className="rounded-[9px] border border-[var(--e-danger)]/25 bg-[var(--e-danger)]/8 px-3 py-2 text-[12px] text-[var(--e-danger)]">
          {errorMsg}
        </p>
      )}
    </Dialog>
  );
}
