"use client";
/** Misto 全局壳状态（主题、多语言、通知与提示音偏好、抽屉状态）。 */
import { atom } from "jotai";
import type { MistoSoundId } from "@/shared/lib/sound";

export type ThemeMode = "light" | "dark";
export type LocaleCode = "zh" | "en" | "ja";
export type DrawerTab = "messages" | "contacts" | "notifications" | "settings" | null;
export type SpaceTab = "brief" | "channel" | "forum" | "voice";

export interface NotifPreferences {
  mentionPush: boolean;
  soundEnabled: boolean;
  soundId: MistoSoundId;
  dnd: boolean;
}

import type { AiChatTurnSeed } from "@/features/ai/aiChannelContext";

export interface AiPanelRequest {
  mode?: "chat" | "summarize" | "chatToPost";
  prompt?: string;
  cmtyId?: string;
  channelId?: string;
  channelName?: string;
  recentTurns?: AiChatTurnSeed[];
  turnsVerified?: boolean;
  nonce: number;
}

export const themeAtom = atom<ThemeMode>("light");
export const localeAtom = atom<LocaleCode>("zh");
export const drawerAtom = atom<DrawerTab>(null);
export const activeSpaceTabAtom = atom<SpaceTab>("channel");
export const hubOpenAtom = atom<boolean>(false);
export const aiPanelRequestAtom = atom<AiPanelRequest | null>(null);
export const notifPrefsAtom = atom<NotifPreferences>({
  mentionPush: true,
  soundEnabled: true,
  soundId: "dewdrop",
  dnd: false,
});
