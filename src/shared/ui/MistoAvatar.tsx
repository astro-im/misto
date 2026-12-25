"use client";
/** 统一头像/图标组件：优先展示后端返回的真实图片 URL，加载失败或无图时自动回退为首字徽章。 */
import { useEffect, useState } from "react";
import { cn } from "@/shared/lib/cn";

export function MistoAvatar({
  src,
  fallback,
  bg,
  alt = "",
  className,
}: {
  src?: string;
  fallback: string;
  bg?: string;
  alt?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const showImage = Boolean(src && /^https?:\/\//i.test(src.trim()) && !failed);

  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden font-semibold text-white select-none",
        className,
      )}
      style={showImage ? undefined : { background: bg || "var(--e-accent)" }}
    >
      {showImage ? (
        <img
          src={src}
          alt={alt || fallback}
          onError={() => setFailed(true)}
          className="block h-full w-full object-cover object-center"
        />
      ) : (
        fallback
      )}
    </span>
  );
}
