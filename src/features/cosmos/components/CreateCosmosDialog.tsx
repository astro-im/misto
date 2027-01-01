"use client";
/** 创建社群弹窗：极简一屏创建体验（Logo 上传 + 名称简介 + 三选一空间类型 + 可选 AI 帮填），后台自动补齐合规默认文字/语音频道结构。 */
import { useEffect, useRef, useState } from "react";
import { useSetAtom } from "jotai";
import { Camera, Check, ImagePlus, Loader2, Sparkles, Upload } from "lucide-react";
import type { TopicCategory } from "@astro/sdk/browser";
import { Dialog } from "@/shared/ui/Dialog";
import { Button } from "@/shared/ui/Button";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { featureFlags } from "@/shared/config/features";
import { useI18n } from "@/shared/i18n";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { mapCommunityToCosmos } from "@/adapters/sdk/mistoSdkSync";
import {
  cosmosListAtom,
  personaAtom,
  toastAtom,
} from "@/features/cosmos/model/mistoStore";

interface ChannelSeedItem {
  groupName: string;
  channelName: string;
  channelType: 0 | 1;
}

const DEFAULT_CHANNEL_SEEDS: ChannelSeedItem[] = [
  { groupName: "交流频道", channelName: "综合大厅", channelType: 0 },
  { groupName: "交流频道", channelName: "干货沉淀", channelType: 0 },
  { groupName: "语音交流", channelName: "主题语音房", channelType: 1 },
];

/** 保障传给服务端的初始频道一定同时包含至少 1 个文字频道与 1 个语音频道，符合语音房与文字区规则。 */
function ensureCompliantChannelSeeds(raw: ChannelSeedItem[]): ChannelSeedItem[] {
  const cleaned = raw
    .map((c) => ({
      groupName: c.groupName.trim() || "交流频道",
      channelName: c.channelName.trim(),
      channelType: c.channelType,
    }))
    .filter((c) => c.channelName.length > 0)
    .slice(0, 8);

  if (cleaned.length === 0) return DEFAULT_CHANNEL_SEEDS;
  const result = [...cleaned];
  if (!result.some((c) => c.channelType === 0)) {
    result.unshift({ groupName: "交流频道", channelName: "综合大厅", channelType: 0 });
  }
  if (!result.some((c) => c.channelType === 1)) {
    result.push({ groupName: "语音交流", channelName: "主题语音房", channelType: 1 });
  }
  return result;
}

const THEME_PALETTE = [
  { hex: "#5B5BF0", accent2: "#818CF8", label: "星云靛" },
  { hex: "#7C3AED", accent2: "#C084FC", label: "极光紫" },
  { hex: "#EC4899", accent2: "#F472B6", label: "晨曦粉" },
  { hex: "#0284C7", accent2: "#38BDF8", label: "冰川蓝" },
  { hex: "#059669", accent2: "#34D399", label: "松针绿" },
  { hex: "#D97706", accent2: "#FBBF24", label: "琥珀金" },
  { hex: "#E11D48", accent2: "#FB7185", label: "绯红星" },
] as const;

type SpaceAccessPreset = "public_open" | "public_apply" | "private_invite";

const SPACE_PRESET_MAP: Record<
  SpaceAccessPreset,
  {
    visibility: "public" | "private";
    accessRule: "open" | "apply" | "invite";
    hint: string;
  }
> = {
  public_open: {
    visibility: "public",
    accessRule: "open",
    hint: "展示在发现广场，任何人可直接加入",
  },
  public_apply: {
    visibility: "public",
    accessRule: "apply",
    hint: "展示在发现广场，加入需管理员审批",
  },
  private_invite: {
    visibility: "private",
    accessRule: "invite",
    hint: "不在广场展示，仅凭邀请码或邀请链接加入",
  },
};

const LOCALE_TO_PRIMARY_LANG: Record<string, string> = {
  "zh-CN": "zh-CN",
  en: "en-US",
  ja: "ja-JP",
};

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function buildAvatarGradient(primaryHex: string): string {
  const matched = THEME_PALETTE.find((item) => item.hex.toLowerCase() === primaryHex.toLowerCase());
  const secondary = matched?.accent2 ?? "#818CF8";
  return `linear-gradient(135deg, ${primaryHex} 0%, ${secondary} 100%)`;
}

interface CreateCosmosDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (cosmosKey: string) => void;
}

export function CreateCosmosDialog({ open, onClose, onCreated }: CreateCosmosDialogProps) {
  const { locale } = useI18n();
  const { client } = useMistoSdk();
  const setCosmosList = useSetAtom(cosmosListAtom);
  const setPersona = useSetAtom(personaAtom);
  const setToast = useSetAtom(toastAtom);

  // 可选 AI 一句话帮填
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiFilling, setAiFilling] = useState(false);
  const [aiFilledHint, setAiFilledHint] = useState("");
  const aiAbortRef = useRef<AbortController | null>(null);

  // 核心表单字段
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [spacePreset, setSpacePreset] = useState<SpaceAccessPreset>("public_open");
  const [topicCategoryId, setTopicCategoryId] = useState("");
  const [topicCategories, setTopicCategories] = useState<TopicCategory[]>([]);
  const [themeColor, setThemeColor] = useState<string>(THEME_PALETTE[0].hex);
  const [channelSeeds, setChannelSeeds] = useState<ChannelSeedItem[]>(DEFAULT_CHANNEL_SEEDS);

  // Logo 上传与拖拽即时预览
  const [avatarUrl, setAvatarUrl] = useState("");
  const [localAvatarPreview, setLocalAvatarPreview] = useState("");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [logoDragActive, setLogoDragActive] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const localObjectUrlsRef = useRef<string[]>([]);

  const cleanupObjectUrls = () => {
    for (const url of localObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    localObjectUrlsRef.current = [];
  };

  useEffect(() => {
    return () => {
      cleanupObjectUrls();
    };
  }, []);

  useEffect(() => {
    if (!open || !client) return;
    let cancelled = false;
    void client.cmty
      .listTopicCategories({ page: 1, pageSize: 50 })
      .then((res) => {
        if (cancelled) return;
        const list = (res?.categories ?? []).filter((c) => c.status !== "disabled");
        setTopicCategories(list);
      })
      .catch(() => {
        if (!cancelled) setTopicCategories([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, client]);

  const resetForm = () => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    cleanupObjectUrls();
    setAiPrompt("");
    setAiFilling(false);
    setAiFilledHint("");
    setName("");
    setDescription("");
    setSpacePreset("public_open");
    setTopicCategoryId("");
    setThemeColor(THEME_PALETTE[0].hex);
    setChannelSeeds(DEFAULT_CHANNEL_SEEDS);
    setAvatarUrl("");
    setLocalAvatarPreview("");
    setUploadingAvatar(false);
    setLogoDragActive(false);
    setFormError("");
    setSubmitting(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const processAvatarFile = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      setToast("请选择 PNG、JPG 或 WebP 格式的图片");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setToast("Logo 图片大小不能超过 8MB");
      return;
    }
    const preview = URL.createObjectURL(file);
    localObjectUrlsRef.current.push(preview);
    setLocalAvatarPreview(preview);

    if (!client) {
      setAvatarUrl(preview);
      return;
    }

    setUploadingAvatar(true);
    try {
      const up = await client.attachment.uploadCommunityAvatar(file, {
        fileName: file.name,
        mimeType: file.type,
      });
      const url =
        up.url || up.previewUrl || (await client.attachment.getPreviewUrl(up.attachmentId));
      if (!url) {
        throw new Error("未获取到有效的社群头像地址");
      }
      setAvatarUrl(url);
    } catch (err) {
      setLocalAvatarPreview("");
      setAvatarUrl("");
      setToast(err instanceof Error ? `Logo 上传失败：${err.message}` : "Logo 上传失败");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleAiBootstrap = async () => {
    const prompt = aiPrompt.trim();
    if (!prompt) {
      setFormError("请先输入一句话描述你想创建的社群主题");
      return;
    }
    if (!client) {
      setFormError("请先登录后使用 AI 帮填");
      return;
    }
    aiAbortRef.current?.abort();
    const ctrl = new AbortController();
    aiAbortRef.current = ctrl;
    setAiFilling(true);
    setFormError("");
    setAiFilledHint("");

    try {
      const res = await client.ai.bootstrapUniverse(prompt, {
        signal: ctrl.signal,
        timeoutMs: 25_000,
      });
      if (ctrl.signal.aborted) return;

      const rawJson = res.structuredJson?.trim();
      let filled = false;

      if (rawJson) {
        try {
          const parsed = JSON.parse(rawJson) as {
            name?: string;
            communityName?: string;
            title?: string;
            description?: string;
            desc?: string;
            visibility?: string;
            accessRule?: string;
            topicCategory?: string;
            topicCategoryId?: string;
            channels?: Array<Record<string, unknown>>;
            channelStructure?: Array<Record<string, unknown>>;
            groups?: Array<{
              groupName?: string;
              name?: string;
              channels?: Array<Record<string, unknown>>;
            }>;
          };

          const aiName = (parsed.name || parsed.communityName || parsed.title || "").trim();
          if (aiName) {
            setName(aiName.slice(0, 30));
            filled = true;
          }
          const aiDesc = (parsed.description || parsed.desc || "").trim();
          if (aiDesc) {
            setDescription(aiDesc.slice(0, 200));
            filled = true;
          }

          if (parsed.visibility === "private" || parsed.accessRule === "invite") {
            setSpacePreset("private_invite");
          } else if (parsed.accessRule === "apply") {
            setSpacePreset("public_apply");
          } else if (parsed.visibility === "public") {
            setSpacePreset("public_open");
          }

          if (
            parsed.topicCategoryId &&
            topicCategories.some((c) => c.categoryId === parsed.topicCategoryId)
          ) {
            setTopicCategoryId(parsed.topicCategoryId);
          } else if (parsed.topicCategory) {
            const matched = topicCategories.find(
              (c) => c.name === parsed.topicCategory || c.name.includes(parsed.topicCategory!),
            );
            if (matched) setTopicCategoryId(matched.categoryId);
          }

          const extracted: ChannelSeedItem[] = [];
          const flat = parsed.channelStructure ?? parsed.channels ?? [];
          for (const item of flat) {
            const chName = String(item.channelName || item.name || "").trim();
            if (!chName) continue;
            const grpName = String(item.groupName || item.category || "交流频道").trim();
            const rawType = item.channelType ?? item.type ?? 0;
            const isVoice = rawType === 1 || String(rawType).toLowerCase().includes("voice");
            extracted.push({
              groupName: grpName,
              channelName: chName,
              channelType: isVoice ? 1 : 0,
            });
          }
          if (extracted.length === 0 && Array.isArray(parsed.groups)) {
            for (const g of parsed.groups) {
              const grpName = (g.groupName || g.name || "交流频道").trim();
              for (const ch of g.channels ?? []) {
                const chName = String(ch.channelName || ch.name || "").trim();
                if (!chName) continue;
                const rawType = ch.channelType ?? ch.type ?? 0;
                const isVoice = rawType === 1 || String(rawType).toLowerCase().includes("voice");
                extracted.push({
                  groupName: grpName,
                  channelName: chName,
                  channelType: isVoice ? 1 : 0,
                });
              }
            }
          }
          if (extracted.length > 0) {
            setChannelSeeds(ensureCompliantChannelSeeds(extracted));
            filled = true;
          }
        } catch {
          /* structuredJson 非标准 JSON 时回退到 fullText */
        }
      }

      if (!filled) {
        if (!name.trim()) setName(prompt.slice(0, 18));
        if (res.fullText?.trim()) setDescription(res.fullText.trim().slice(0, 200));
      }

      setAiFilledHint("已为你填好名称与简介，核对无误后点击下方创建即可");
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setFormError(err instanceof Error ? `AI 规划失败：${err.message}` : "AI 服务暂不可用，请直接填写");
    } finally {
      if (aiAbortRef.current === ctrl) {
        aiAbortRef.current = null;
        setAiFilling(false);
      }
    }
  };

  const handleConfirmCreate = async () => {
    if (submitting || aiFilling || uploadingAvatar) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError("请填写社群名称");
      return;
    }

    setFormError("");
    const trimmedDesc = description.trim() || "由 Misto 创建的专属兴趣空间";
    const { visibility, accessRule } = SPACE_PRESET_MAP[spacePreset];
    const validChannels = ensureCompliantChannelSeeds(channelSeeds);
    const primaryLanguage = LOCALE_TO_PRIMARY_LANG[locale] || "zh-CN";

    if (client) {
      setSubmitting(true);
      try {
        const created = await client.cmty.create({
          name: trimmedName,
          description: trimmedDesc,
          ...(avatarUrl ? { avatar: avatarUrl } : {}),
          visibility,
          accessRule,
          primaryLanguage,
          ...(visibility === "public" && topicCategoryId ? { topicCategoryId } : {}),
          appearance: { themeColor },
          channelStructure: validChannels,
        });
        const mapped = mapCommunityToCosmos(created, true, 0);
        const enriched = {
          ...mapped,
          avatarUrl: mapped.avatarUrl || avatarUrl || undefined,
        };
        setCosmosList((prev) => [enriched, ...prev]);
        setPersona("owner");
        resetForm();
        onClose();
        onCreated(enriched.key);
        setToast(`社群「${enriched.name}」创建成功`);
      } catch (err) {
        setFormError(err instanceof Error ? `创建失败：${err.message}` : "创建社群失败，请稍后重试");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const key = `custom_${Date.now()}`;
    setCosmosList((prev) => [
      {
        key,
        cat: topicCategories.find((c) => c.categoryId === topicCategoryId)?.name || "兴趣",
        name: trimmedName,
        avatar: Array.from(trimmedName)[0] || "社",
        avatarUrl: avatarUrl || undefined,
        themeColor,
        gradient: buildAvatarGradient(themeColor),
        vis: visibility === "private" ? "私密" : "公开",
        accessRule,
        members: 1,
        online: 1,
        joined: true,
        desc: trimmedDesc,
        sampleCh: `#${validChannels[0].channelName}`,
        headline: `欢迎来到「${trimmedName}」，开启今天的交流吧。`,
        voiceTitle: `${trimmedName} · 语音沙龙`,
      },
      ...prev,
    ]);
    resetForm();
    onClose();
    onCreated(key);
    setToast(`已创建社群「${trimmedName}」`);
  };

  const displayAvatarSrc = localAvatarPreview || avatarUrl;
  const monogramChar = Array.from(name.trim())[0] || "";

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="创建新社群"
      subtitle="上传专属 Logo 并填写名称，默认频道与权限将按规范自动初始化"
      size="md"
      bodyClassName="gap-4 px-5 py-5"
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <Button variant="glass" onClick={handleClose}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={submitting || aiFilling || uploadingAvatar}
            onClick={() => void handleConfirmCreate()}
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>创建中…</span>
              </>
            ) : (
              "立即创建"
            )}
          </Button>
        </div>
      }
    >
      {/* 1. 干净独立的 Logo 拖拽/上传区 + 品牌主色（无叠层、无遮挡） */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!logoDragActive) setLogoDragActive(true);
        }}
        onDragLeave={() => setLogoDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setLogoDragActive(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void processAvatarFile(file);
        }}
        className={`flex items-center gap-4 rounded-[14px] border p-3.5 transition ${
          logoDragActive
            ? "border-[var(--e-accent)] bg-[var(--e-active)]"
            : "border-[var(--e-border)] bg-[var(--e-bg)]/55"
        }`}
      >
        <div className="relative shrink-0">
          <button
            type="button"
            disabled={uploadingAvatar}
            onClick={() => avatarInputRef.current?.click()}
            aria-label="上传社群 Logo"
            title="点击或拖拽图片上传社群 Logo"
            className="group relative flex h-[72px] w-[72px] cursor-pointer items-center justify-center overflow-hidden rounded-[18px] text-white shadow-sm ring-2 ring-[var(--e-surface)] transition hover:scale-[1.02] disabled:cursor-wait"
            style={
              displayAvatarSrc ? undefined : { background: buildAvatarGradient(themeColor) }
            }
          >
            {displayAvatarSrc ? (
              <img
                src={displayAvatarSrc}
                alt="社群 Logo 预览"
                className="h-full w-full object-cover"
              />
            ) : monogramChar ? (
              <>
                <span className="pointer-events-none absolute inset-1.5 rounded-[13px] border border-dashed border-white/40" />
                <span className="text-[25px] font-bold tracking-tight">{monogramChar}</span>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center gap-1">
                <span className="pointer-events-none absolute inset-1.5 rounded-[13px] border border-dashed border-white/55" />
                <ImagePlus className="h-5 w-5 text-white/95" />
                <span className="text-[10px] font-medium tracking-wide text-white/90">LOGO</span>
              </div>
            )}

            {!uploadingAvatar && (
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-black/45 opacity-0 backdrop-blur-[2px] transition-opacity group-hover:opacity-100">
                <Camera className="h-4 w-4 text-white" />
                <span className="text-[10.5px] font-medium text-white">
                  {displayAvatarSrc ? "更换" : "上传"}
                </span>
              </span>
            )}

            {uploadingAvatar && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={uploadingAvatar}
            onClick={() => avatarInputRef.current?.click()}
            tabIndex={-1}
            aria-hidden="true"
            className="absolute -right-1 -bottom-1 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-[var(--e-border-strong)] bg-[var(--e-surface)] text-[var(--e-ink2)] shadow-xs transition hover:border-[var(--e-accent)] hover:text-[var(--e-accent)]"
          >
            <Camera className="h-3 w-3" />
          </button>

          <input
            ref={avatarInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void processAvatarFile(file);
            }}
          />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-[var(--e-ink)]">社群 Logo</span>
              <span className="text-[11px] text-[var(--e-muted)]">
                {logoDragActive ? "松开即可上传" : "1:1 方形，可拖拽图片"}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--e-accent)]/30 bg-[var(--e-active)] px-2.5 text-[11.5px] font-medium text-[var(--e-accent)] transition hover:border-[var(--e-accent)]/60 disabled:opacity-50"
              >
                <Upload className="h-3 w-3" />
                <span>
                  {uploadingAvatar ? "上传中…" : displayAvatarSrc ? "更换" : "上传图片"}
                </span>
              </button>
              {displayAvatarSrc && !uploadingAvatar && (
                <button
                  type="button"
                  onClick={() => {
                    setAvatarUrl("");
                    setLocalAvatarPreview("");
                  }}
                  className="inline-flex h-7 cursor-pointer items-center rounded-[7px] border border-[var(--e-border)] bg-[var(--e-surface)] px-2 text-[11.5px] text-[var(--e-muted)] transition hover:text-[var(--e-danger)]"
                >
                  移除
                </button>
              )}
            </div>
          </div>

          {/* 主题色圆点行（未传图时作为首字徽章配色） */}
          <div className="flex items-center gap-2 pt-0.5">
            <span className="text-[11px] text-[var(--e-muted)]">主题色</span>
            <div className="flex items-center gap-1.5">
              {THEME_PALETTE.map((swatch) => {
                const active = themeColor.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    onClick={() => setThemeColor(swatch.hex)}
                    title={swatch.label}
                    aria-label={`主题色：${swatch.label}`}
                    className={`flex h-5 w-5 cursor-pointer items-center justify-center rounded-full transition ${
                      active
                        ? "ring-2 ring-[var(--e-ink)]/75 ring-offset-1 ring-offset-[var(--e-surface)]"
                        : "opacity-75 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  >
                    {active && <Check className="h-2.5 w-2.5 text-white" strokeWidth={2.8} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 2. 可选一句话 AI 帮填（单行极简，不喧宾夺主） */}
      {featureFlags.enableAi && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 rounded-[10px] border border-[var(--e-ai-border)] [background:var(--e-ai-soft)] p-1.5 pl-3">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--e-ai)]" />
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter" && aiPrompt.trim() && !aiFilling) {
                  e.preventDefault();
                  void handleAiBootstrap();
                }
              }}
              placeholder="选填：输入一句话主题（如周末露营同好），让 AI 自动帮你起名写简介…"
              className="h-7.5 min-w-0 flex-1 bg-transparent text-[12.5px] text-[var(--e-ink)] outline-none placeholder:text-[var(--e-muted)]"
            />
            <Button
              variant="ai"
              size="sm"
              disabled={aiFilling || !aiPrompt.trim()}
              onClick={() => void handleAiBootstrap()}
              className="h-7.5 shrink-0 px-2.5 text-[11.5px]"
            >
              {aiFilling ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>生成中</span>
                </>
              ) : (
                "AI 帮填"
              )}
            </Button>
          </div>
          {aiFilledHint && (
            <p className="px-1 text-[11px] font-medium text-[var(--e-accent)]">{aiFilledHint}</p>
          )}
        </div>
      )}

      {/* 3. 社群名称 & 简介 */}
      <div className="space-y-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-[12.5px] font-semibold text-[var(--e-ink)]">
              社群名称 <span className="text-[var(--e-danger)]">*</span>
            </label>
            <span className="text-[11px] tabular-nums text-[var(--e-muted)]">{name.length}/30</span>
          </div>
          <input
            type="text"
            maxLength={30}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="给你的社群起个名字"
            className="h-10 w-full rounded-[9px] border border-[var(--e-border-strong)] bg-[var(--e-surface)] px-3.5 text-[13.5px] text-[var(--e-ink)] outline-none transition focus:border-[var(--e-accent)] focus:ring-3 focus:ring-[var(--e-accent)]/12"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-[12.5px] font-semibold text-[var(--e-ink)]">社群简介</label>
            <span className="text-[11px] tabular-nums text-[var(--e-muted)]">
              {description.length}/200
            </span>
          </div>
          <textarea
            rows={2}
            maxLength={200}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="选填：简单介绍这里的讨论主题或欢迎语…"
            className="w-full resize-none rounded-[9px] border border-[var(--e-border-strong)] bg-[var(--e-surface)] px-3.5 py-2 text-[13px] leading-relaxed text-[var(--e-ink)] outline-none transition focus:border-[var(--e-accent)] focus:ring-3 focus:ring-[var(--e-accent)]/12"
          />
        </div>
      </div>

      {/* 4. 极简三选一加入规则（合并繁琐的可见性/加入方式矩阵） */}
      <div className="space-y-1.5">
        <label className="block text-[12.5px] font-semibold text-[var(--e-ink)]">加入权限</label>
        <SegmentedControl<SpaceAccessPreset>
          value={spacePreset}
          options={[
            { value: "public_open", label: "公开自由加入" },
            { value: "public_apply", label: "公开需审批" },
            { value: "private_invite", label: "私密仅邀请" },
          ]}
          onChange={setSpacePreset}
          className="flex w-full [&>button]:flex-1"
        />
        <p className="text-[11.5px] text-[var(--e-muted)]">
          {SPACE_PRESET_MAP[spacePreset].hint}
        </p>
      </div>

      {/* 仅公开社群且后台配置了分类时展示一行可选分类 */}
      {spacePreset !== "private_invite" && topicCategories.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <label className="shrink-0 text-[12.5px] font-medium text-[var(--e-ink2)]">
            广场分类（选填）
          </label>
          <select
            value={topicCategoryId}
            onChange={(e) => setTopicCategoryId(e.target.value)}
            className="h-9 max-w-[240px] flex-1 rounded-[9px] border border-[var(--e-border-strong)] bg-[var(--e-surface)] px-3 text-[12.5px] text-[var(--e-ink)] outline-none transition focus:border-[var(--e-accent)]"
          >
            <option value="">暂不分类</option>
            {topicCategories.map((cat) => (
              <option key={cat.categoryId} value={cat.categoryId}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {formError && (
        <p className="rounded-[9px] border border-[var(--e-danger)]/25 bg-[var(--e-danger-soft)] px-3 py-2 text-[12px] font-medium text-[var(--e-danger)]">
          {formError}
        </p>
      )}
    </Dialog>
  );
}
