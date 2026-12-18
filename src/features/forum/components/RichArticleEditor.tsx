"use client";
/** 可视化干货富文本编辑器：提供所见即所得工具栏、截图粘贴/本地上传图片与实时排版预览，底层输出标准 Markdown。 */
import { useRef, useState } from "react";
import {
  Bold,
  Code2,
  Eye,
  Heading2,
  Heading3,
  ImagePlus,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Pencil,
  Quote,
} from "lucide-react";
import { useMistoSdk } from "@/adapters/sdk/MistoSdkProvider";
import { Button } from "@/shared/ui/Button";
import { getClipboardImageFiles } from "@/shared/lib/clipboardImage";
import { ArticleBodyRenderer } from "./ArticleBodyRenderer";

interface RichArticleEditorProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  rows?: number;
}

export function RichArticleEditor({
  value,
  onChange,
  placeholder = "写下你的想法、攻略或复盘，支持直接粘贴截图或点击上方工具栏排版…",
  rows = 7,
}: RichArticleEditorProps) {
  const { client } = useMistoSdk();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<"write" | "preview">("write");
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  const [linkBarOpen, setLinkBarOpen] = useState(false);
  const [linkText, setLinkText] = useState("");
  const [linkUrl, setLinkUrl] = useState("");

  const applyWrap = (prefix: string, suffix: string, fallbackText: string) => {
    setTab("write");
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${value && !value.endsWith("\n") ? "\n" : ""}${prefix}${fallbackText}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || fallbackText;
    const next = `${value.slice(0, start)}${prefix}${selected}${suffix}${value.slice(end)}`;
    onChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const selStart = start + prefix.length;
      el.setSelectionRange(selStart, selStart + selected.length);
    });
  };

  const applyLinePrefix = (prefix: string, fallbackText: string) => {
    setTab("write");
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${value && !value.endsWith("\n") ? "\n" : ""}${prefix}${fallbackText}\n`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const needsLeadingNewline = start > 0 && value[start - 1] !== "\n";
    const lead = needsLeadingNewline ? "\n" : "";
    const content = selected
      ? selected
          .split("\n")
          .map((line) => `${prefix}${line}`)
          .join("\n")
      : `${prefix}${fallbackText}`;
    const next = `${value.slice(0, start)}${lead}${content}${value.slice(end)}`;
    onChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + lead.length + content.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      onChange(value.trim() ? `${value.trim()}\n\n${snippet}\n` : `${snippet}\n`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const lead = start > 0 && value[start - 1] !== "\n" ? "\n\n" : "";
    const next = `${value.slice(0, start)}${lead}${snippet}\n${value.slice(end)}`;
    onChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + lead.length + snippet.length + 1;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const uploadAndInsertImages = async (files: File[]) => {
    if (!files.length) return;
    if (!client) {
      setUploadErr("请先登录后再上传图片");
      return;
    }
    setUploading(true);
    setUploadErr("");
    try {
      for (const file of files) {
        const up = await client.attachment.uploadFile(file, {
          scene: "article_image",
          fileName: file.name || "image.png",
          mimeType: file.type || "image/png",
        });
        const url =
          up.url ||
          up.previewUrl ||
          (await client.attachment.getPreviewUrl(up.attachmentId));
        if (url) {
          insertAtCursor(`![${file.name || "图片"}](${url})`);
        }
      }
    } catch (err) {
      setUploadErr(err instanceof Error ? `图片上传失败：${err.message}` : "图片上传失败");
    } finally {
      setUploading(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const imageFiles = getClipboardImageFiles(e.clipboardData);
    if (imageFiles.length > 0) {
      e.preventDefault();
      void uploadAndInsertImages(imageFiles);
    }
  };

  const handleInsertLink = () => {
    const url = linkUrl.trim();
    if (!url) return;
    const label = linkText.trim() || url;
    insertAtCursor(`[${label}](${url})`);
    setLinkText("");
    setLinkUrl("");
    setLinkBarOpen(false);
  };

  const toolBtnCls =
    "inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--e-ink2)] transition hover:bg-[var(--e-hover)] hover:text-[var(--e-accent)]";

  return (
    <div className="overflow-hidden rounded-[12px] border border-[var(--e-border-strong)] bg-[var(--e-surface)] focus-within:border-[var(--e-accent)]">
      {/* 顶部可视化排版工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--e-border)] bg-[var(--e-subtle)]/70 px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-0.5">
          <button
            type="button"
            title="大标题"
            onClick={() => applyLinePrefix("## ", "小节标题")}
            className={toolBtnCls}
          >
            <Heading2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="子标题"
            onClick={() => applyLinePrefix("### ", "子标题")}
            className={toolBtnCls}
          >
            <Heading3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="加粗"
            onClick={() => applyWrap("**", "**", "重点文字")}
            className={toolBtnCls}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="引用块"
            onClick={() => applyLinePrefix("> ", "引用观点或结论")}
            className={toolBtnCls}
          >
            <Quote className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="无序列表"
            onClick={() => applyLinePrefix("- ", "要点内容")}
            className={toolBtnCls}
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="有序列表"
            onClick={() => applyLinePrefix("1. ", "步骤内容")}
            className={toolBtnCls}
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="代码块"
            onClick={() => applyWrap("\n```\n", "\n```\n", "代码或配置片段")}
            className={toolBtnCls}
          >
            <Code2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="插入链接"
            onClick={() => setLinkBarOpen((v) => !v)}
            className={`${toolBtnCls} ${linkBarOpen ? "bg-[var(--e-active)] text-[var(--e-accent)]" : ""}`}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="上传图片（也支持直接粘贴截图）"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11.5px] font-medium text-[var(--e-accent)] transition hover:bg-[var(--e-active)] disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5" />
            )}
            <span>{uploading ? "上传中…" : "插图"}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void uploadAndInsertImages(files);
            }}
          />
        </div>

        {/* 编辑 / 实时预览切换 */}
        <div className="inline-flex rounded-[8px] bg-[var(--e-bg)] p-0.5 text-[11.5px]">
          <button
            type="button"
            onClick={() => setTab("write")}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-0.5 font-medium transition ${
              tab === "write"
                ? "bg-[var(--e-surface)] text-[var(--e-ink)] shadow-xs"
                : "text-[var(--e-muted)] hover:text-[var(--e-ink)]"
            }`}
          >
            <Pencil className="h-3 w-3" />
            <span>编辑</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("preview")}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-0.5 font-medium transition ${
              tab === "preview"
                ? "bg-[var(--e-surface)] text-[var(--e-accent)] shadow-xs"
                : "text-[var(--e-muted)] hover:text-[var(--e-ink)]"
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>预览</span>
          </button>
        </div>
      </div>

      {/* 插入链接行内条 */}
      {linkBarOpen && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--e-border)] bg-[var(--e-bg)] px-2.5 py-2">
          <input
            value={linkText}
            onChange={(e) => setLinkText(e.target.value)}
            placeholder="链接文字（选填）"
            className="h-7 w-28 rounded-[7px] border border-[var(--e-border)] bg-[var(--e-surface)] px-2 text-[12px] text-[var(--e-ink)] outline-none focus:border-[var(--e-accent)]"
          />
          <input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://..."
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleInsertLink();
              }
            }}
            className="h-7 min-w-[140px] flex-1 rounded-[7px] border border-[var(--e-border)] bg-[var(--e-surface)] px-2 text-[12px] text-[var(--e-ink)] outline-none focus:border-[var(--e-accent)]"
          />
          <Button size="sm" variant="primary" onClick={handleInsertLink}>
            插入
          </Button>
        </div>
      )}

      {uploadErr && (
        <div className="border-b border-[var(--e-danger)]/20 bg-[var(--e-danger-soft)] px-3 py-1.5 text-[11.5px] text-[var(--e-danger)]">
          {uploadErr}
        </div>
      )}

      {tab === "write" ? (
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={handlePaste}
          rows={rows}
          placeholder={placeholder}
          className="w-full resize-y bg-transparent p-3 text-[13.5px] leading-relaxed text-[var(--e-ink)] outline-none"
        />
      ) : (
        <div className="min-h-[168px] max-h-[340px] overflow-y-auto p-3.5">
          {value.trim() ? (
            <ArticleBodyRenderer body={value} />
          ) : (
            <p className="text-[12.5px] text-[var(--e-muted)]">还没有正文内容，切回「编辑」开始输入…</p>
          )}
        </div>
      )}
    </div>
  );
}
