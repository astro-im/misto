/** Misto · 奇点根布局：挂载 Jotai 与长生命周期 @astro/sdk 会话。 */
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Provider } from "jotai";
import { MistoSdkProvider } from "@/adapters/sdk/MistoSdkProvider";
import { PwaBootstrap } from "@/features/pwa/PwaBootstrap";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f9fc" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0f17" },
  ],
};

export const metadata: Metadata = {
  title: "Misto · 奇点",
  description: "少爬楼，多同频 — 简单、有灵性的轻兴趣社群",
  manifest: "/manifest.webmanifest?v=4",
  appleWebApp: {
    capable: true,
    title: "奇点",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icon.svg?v=4", type: "image/svg+xml" },
      { url: "/favicon.ico?v=4", sizes: "any" },
      { url: "/icons/icon-192.png?v=4", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png?v=4", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/favicon.ico?v=4",
    apple: [{ url: "/icons/apple-touch-icon.png?v=4", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" data-theme="light">
      <body className="h-dvh w-full overflow-hidden">
        <Provider>
          <PwaBootstrap />
          <MistoSdkProvider>{children}</MistoSdkProvider>
        </Provider>
      </body>
    </html>
  );
}
