"use client";
/** Misto 统一三级弹窗（Portal 至 body，三段式 Header / Body / Footer + 常用分辨率自适应）。 */
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { BACK_PRIORITY, useBackLayer } from "@/shared/lib/backNavigation";

export type DialogSize = "sm" | "md" | "lg" | "xl";

const sizeMap: Record<DialogSize, string> = {
  sm: "max-w-[min(92vw,420px)]",
  md: "max-w-[min(92vw,520px)]",
  lg: "max-w-[min(94vw,680px)]",
  xl: "h-dvh max-h-dvh rounded-none border-0 md:max-w-[min(94vw,940px)] md:h-[min(84vh,720px)] md:max-h-[calc(100vh-48px)] md:rounded-2xl md:border",
};

export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  size = "md",
  bodyClassName,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: DialogSize;
  bodyClassName?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  // 所有弹窗统一接入返回手势：返回时优先关闭最上层弹窗，而不是离开站点
  useBackLayer(open, onClose, BACK_PRIORITY.dialog);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const isFullScreenMobile = size === "xl";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      className={cn(
        "fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(15,18,30,0.32)] backdrop-blur-[6px]",
        isFullScreenMobile ? "p-0 md:p-6" : "p-3 sm:p-6",
      )}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "w-full max-h-[calc(100dvh-24px)] sm:max-h-[calc(100vh-48px)] rounded-2xl overflow-hidden bg-[var(--e-surface)] border border-[var(--e-border-strong)] shadow-[var(--e-dialog-shadow)] flex flex-col",
          sizeMap[size],
        )}
      >
        <div
          className={cn(
            "px-4 sm:px-5 pt-4 pb-3 border-b border-[var(--e-border)] flex items-start justify-between gap-3 shrink-0",
            isFullScreenMobile && "pt-[max(0.875rem,env(safe-area-inset-top))] md:pt-4",
          )}
        >
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-snug text-[var(--e-ink)] truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[var(--e-muted)] mt-0.5 leading-snug line-clamp-2 sm:line-clamp-none">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--e-muted)] hover:bg-[var(--e-hover)] hover:text-[var(--e-ink)] cursor-pointer transition shrink-0"
          >
            <X size={15} strokeWidth={1.9} />
          </button>
        </div>

        <div
          className={cn(
            "px-4 sm:px-5 py-4 sm:py-[18px] flex-1 min-h-0 overflow-y-auto flex flex-col gap-3.5 [&>*]:shrink-0",
            bodyClassName,
          )}
        >
          {children}
        </div>

        {footer && (
          <div
            className={cn(
              "px-4 sm:px-5 py-3 border-t border-[var(--e-border)] bg-[var(--e-bg)] flex items-center justify-end gap-2 shrink-0",
              isFullScreenMobile && "pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3",
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
