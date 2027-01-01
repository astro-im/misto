"use client";
/**
 * Misto · 奇点全域「晨雾星轨（Ethereal Orbit）」环境背景层。
 * 统一承载：冷雾/深空全域弥散星云底纹 + 渐隐建筑微点阵 + 极细奇点同心星轨几何弧线 + 慢呼吸柔光团 + 胶片微噪点。
 * 内部完全 pointer-events-none 且 overflow-hidden，零布局侵入、不会撑大任何滚动容器。
 */

export function AmbientBackdrop({
  mode = "contained",
}: {
  /** contained 用于 h-dvh 锁定壳体（absolute inset-0）；fixed 用于独立可滚动落地页（/login、/invite） */
  mode?: "contained" | "fixed";
}) {
  const positionClass = mode === "fixed" ? "fixed inset-0" : "absolute inset-0";

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none ${positionClass} z-0 overflow-hidden select-none`}
    >
      {/* 1. 全域多象限弥散星云底画布（彻底告别大白墙，宽屏左右留白均有柔和冷雾色彩过渡） */}
      <div
        className="absolute inset-0"
        style={{ background: "var(--e-canvas-wash)" }}
      />

      {/* 2. 三组慢速呼吸漂移光晕（左上靛紫、右上冰青、左下樱粉） */}
      {/* --e-aura-* 已是向透明衰减的径向渐变，无需再叠加大尺寸 filter: blur，避免首屏高开销栅格化 */}
      <div
        className="misto-drift absolute -top-36 -left-24 h-[640px] w-[640px] rounded-full opacity-95"
        style={{ background: "var(--e-aura-1)" }}
      />
      <div
        className="misto-drift-slow absolute -top-24 -right-16 h-[620px] w-[620px] rounded-full opacity-90"
        style={{ background: "var(--e-aura-3)" }}
      />
      <div
        className="misto-drift absolute -bottom-40 left-[12%] h-[580px] w-[680px] rounded-full opacity-90"
        style={{ background: "var(--e-aura-2)" }}
      />

      {/* 3. 边缘显影、中心柔隐的建筑微点阵肌理（让两侧留白有精致墙面质感，中心阅读区保持干净） */}
      <div className="misto-backdrop-dots absolute inset-0" />

      {/* 4. 奇点同心星轨几何细线（极细矢量星环 + 经纬虚线环 + 星芒刻度交点） */}
      <svg
        viewBox="0 0 1600 1000"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
        fill="none"
      >
        {/* 右上主奇点同心轨道簇 */}
        <g stroke="var(--e-orbit-stroke)" strokeWidth="1">
          <circle cx="1320" cy="140" r="260" />
          <circle cx="1320" cy="140" r="430" strokeDasharray="3 7" />
          <circle cx="1320" cy="140" r="620" />
          <ellipse
            cx="1320"
            cy="140"
            rx="760"
            ry="340"
            transform="rotate(-18 1320 140)"
          />
        </g>

        {/* 左下副星轨弧线簇 */}
        <g stroke="var(--e-orbit-stroke)" strokeWidth="1">
          <circle cx="210" cy="880" r="290" />
          <circle cx="210" cy="880" r="490" strokeDasharray="4 8" />
          <ellipse
            cx="210"
            cy="880"
            rx="690"
            ry="310"
            transform="rotate(-16 210 880)"
          />
        </g>

        {/* 贯穿天顶的微弧赤道参考线 */}
        <path
          d="M -120 310 Q 780 90 1720 390"
          stroke="var(--e-orbit-stroke)"
          strokeWidth="1"
          strokeDasharray="2 8"
        />

        {/* 轨道交汇处的微星芒与刻度十字（呼应「奇点」主题） */}
        <g stroke="var(--e-orbit-accent)" strokeWidth="1.15" strokeLinecap="round">
          {/* 右上近轨星点 (1060, 140) */}
          <path d="M1054 140 H1066 M1060 134 V146" />
          <circle cx="1060" cy="140" r="2.2" fill="var(--e-orbit-accent)" stroke="none" />

          {/* 右侧中轨星点 (1462, 546) */}
          <path d="M1457 546 H1467 M1462 541 V551" />
          <circle cx="1462" cy="546" r="1.8" fill="var(--e-orbit-accent)" stroke="none" />

          {/* 左侧外轨星点 (148, 394) */}
          <path d="M142 394 H154 M148 388 V400" />
          <circle cx="148" cy="394" r="2.2" fill="var(--e-orbit-accent)" stroke="none" />

          {/* 左下中轨星点 (678, 735) */}
          <path d="M673 735 H683 M678 730 V740" />
        </g>
      </svg>

      {/* 5. 顶边柔和天光高光带 + 极细亚麻胶片噪点（消除渐变色带塑料感） */}
      <div
        className="absolute inset-x-0 top-0 h-px"
        style={{ background: "var(--e-top-sheen)" }}
      />
      <div className="misto-backdrop-grain absolute inset-0" />
    </div>
  );
}
