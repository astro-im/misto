"use client";
/** Misto · 奇点统一品牌 Logo（方案 A：奇点 M）。 */
import { useId } from "react";

export interface MistoLogoProps {
  className?: string;
  "aria-label"?: string;
}

export function MistoLogo({ className = "h-7 w-7", "aria-label": ariaLabel }: MistoLogoProps) {
  const uid = useId();
  const bgId = `misto-logo-bg-${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="6" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6366F1" />
          <stop offset="55%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#312E81" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="15.25"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="1.5"
      />
      <path
        d="M16 43V26.5C16 21.8 20.8 19.2 24.4 22.1L32 28.4L39.6 22.1C43.2 19.2 48 21.8 48 26.5V43"
        stroke="#FFFFFF"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="40.5" r="4.2" fill="#A5F3FC" />
    </svg>
  );
}
