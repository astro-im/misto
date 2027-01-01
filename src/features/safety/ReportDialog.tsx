"use client";
/** 全站统一的举报与拉黑弹窗（完整对齐 @astro/sdk ComplaintService：类型、说明、证据截图、关联消息与拉黑）。 */
import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { Dialog } from "@/shared/ui/Dialog";
import { Button } from "@/shared/ui/Button";
import { cn } from "@/shared/lib/cn";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";

export interface ReportTarget {
  /** 展示给用户的举报对象文案 */
  label: string;
  /** 后端投诉目标类型 */
  kind: "user" | "community" | "app";
  /** userId 或 communityId（app 类型留空） */
  targetId?: string;
  /** 关联消息 serverMsgId 列表 */
  messageIds?: string[];
  /** 可选同步拉黑的用户 ID 与显示名 */
  blockUserId?: string;
  blockUserName?: string;
}

export interface ReportSubmitPayload {
  reason: string;
  note: string;
  alsoBlock: boolean;
  evidenceImages: string[];
  signal?: AbortSignal;
}

export const REPORT_REASONS = [
  "人身攻击 / 骚扰",
  "涉嫌诈骗 / 引流转账",
  "垃圾广告 / 刷屏",
  "色情低俗内容",
  "违法违规内容",
  "其他违规问题",
] as const;

export function ReportDialog({
  open,
  target,
  onClose,
  onSubmitted,
}: {
  open: boolean;
  target: ReportTarget | null;
  onClose: () => void;
  onSubmitted: (payload: ReportSubmitPayload) => Promise<boolean> | boolean;
}) {
  const { client, user } = useMistoSdk();
  const [reason, setReason] = useState<string>(REPORT_REASONS[0]);
  const [note, setNote] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [evidenceImages, setEvidenceImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submitEpochRef = useRef(0);
  const abortCtrlRef = useRef<AbortController | null>(null);

  const canBlockUser = Boolean(
    target?.blockUserId && target.blockUserId !== user?.userId,
  );

  const resetForm = () => {
    setReason(REPORT_REASONS[0]);
    setNote("");
    setAlsoBlock(false);
    setEvidenceImages([]);
    setUploadError("");
    setSubmitError("");
    setSubmitting(false);
  };

  // 绝不因请求进行中而锁死关闭/取消；通过 AbortController 真中断在途 RPC 并递增 epoch 丢弃迟到回调
  const handleClose = () => {
    submitEpochRef.current += 1;
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = null;
    resetForm();
    onClose();
  };

  const handlePickEvidence = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length || !client) return;
    const remain = Math.max(0, 9 - evidenceImages.length);
    if (remain <= 0) {
      setUploadError("最多上传 9 张证据截图");
      return;
    }
    setUploading(true);
    setUploadError("");
    try {
      const uploaded: string[] = [];
      for (const file of files.slice(0, remain)) {
        const up = await client.attachment.uploadComplaintImage(file, {
          fileName: file.name,
          mimeType: file.type,
        });
        const url =
          up.url ||
          up.previewUrl ||
          (await client.attachment.getPreviewUrl(up.attachmentId));
        if (url) uploaded.push(url);
      }
      if (uploaded.length > 0) {
        setEvidenceImages((prev) => [...prev, ...uploaded].slice(0, 9));
      }
    } catch (err) {
      setUploadError(err instanceof Error ? `截图上传失败：${err.message}` : "截图上传失败");
    } finally {
      setUploading(false);
    }
  };

  const handleConfirm = async () => {
    if (submitting || uploading) return;
    const epoch = ++submitEpochRef.current;
    abortCtrlRef.current?.abort();
    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;
    setSubmitting(true);
    setSubmitError("");
    try {
      const ok = await onSubmitted({
        reason,
        note: note.trim(),
        alsoBlock: canBlockUser && alsoBlock,
        evidenceImages,
        signal: ctrl.signal,
      });
      if (submitEpochRef.current !== epoch) return;
      if (ok !== false) {
        resetForm();
        onClose();
      } else {
        setSubmitError("提交未成功或服务端响应超时，你可以重试或点击取消关闭。");
      }
    } finally {
      if (abortCtrlRef.current === ctrl) {
        abortCtrlRef.current = null;
      }
      if (submitEpochRef.current === epoch) {
        setSubmitting(false);
      }
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="举报与安全处理"
      subtitle={target ? `举报对象：${target.label}` : undefined}
      size="md"
      footer={
        <>
          <Button variant="glass" onClick={handleClose}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={submitting || uploading}
            onClick={() => void handleConfirm()}
          >
            {submitting ? "提交中…" : "提交举报"}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-2">
          {REPORT_REASONS.map((item) => {
            const active = item === reason;
            return (
              <button
                key={item}
                type="button"
                onClick={() => setReason(item)}
                className={cn(
                  "p-2.5 rounded-lg border text-left cursor-pointer transition",
                  active
                    ? "border-[var(--e-accent)] bg-[var(--e-active)] text-[var(--e-accent)] font-semibold"
                    : "border-[var(--e-border)] bg-[var(--e-bg)] text-[var(--e-ink2)] hover:bg-[var(--e-hover)]",
                )}
              >
                {item}
              </button>
            );
          })}
        </div>

        <textarea
          rows={3}
          maxLength={400}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="补充说明（选填，最多 400 字，平台将在 24 小时内核实处理）…"
          className="w-full p-3 rounded-[9px] bg-[var(--e-bg)] border border-[var(--e-border-strong)] outline-none focus:border-[var(--e-accent)] resize-none text-xs text-[var(--e-ink)]"
        />

        {/* 证据截图上传（最多 9 张，走真实 attachment.uploadFile） */}
        {client && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[var(--e-muted)]">
                证据截图（选填，{evidenceImages.length}/9）
              </span>
              <button
                type="button"
                disabled={uploading || evidenceImages.length >= 9}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--e-border-strong)] bg-[var(--e-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--e-ink2)] transition hover:border-[var(--e-accent)] hover:text-[var(--e-accent)] disabled:opacity-45"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{uploading ? "上传中…" : "添加截图"}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => void handlePickEvidence(e)}
              />
            </div>

            {evidenceImages.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {evidenceImages.map((url, idx) => (
                  <div
                    key={`${url}_${idx}`}
                    className="relative h-14 w-14 overflow-hidden rounded-lg border border-[var(--e-border)] bg-[var(--e-subtle)]"
                  >
                    <img src={url} alt={`证据 ${idx + 1}`} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() =>
                        setEvidenceImages((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="移除截图"
                      className="absolute top-0.5 right-0.5 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {uploadError && <p className="text-[11px] text-[var(--e-danger)]">{uploadError}</p>}
          </div>
        )}

        {canBlockUser && (
          <label className="flex items-center gap-2 cursor-pointer text-[var(--e-ink2)]">
            <input
              type="checkbox"
              checked={alsoBlock}
              onChange={(e) => setAlsoBlock(e.target.checked)}
              className="accent-[var(--e-accent)]"
            />
            <span>
              提交举报的同时屏蔽 / 拉黑{target?.blockUserName ? `「${target.blockUserName}」` : "该用户"}
            </span>
          </label>
        )}

        {submitError && (
          <p className="rounded-lg border border-[var(--e-danger)]/25 bg-[var(--e-danger-soft)] px-3 py-2 text-[11.5px] text-[var(--e-danger)]">
            {submitError}
          </p>
        )}
      </div>
    </Dialog>
  );
}
