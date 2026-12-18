/** 频道默认选中策略：进入社群时永远优先落在可访问的文字频道，绝不把语音频道当成默认落地页。 */

/** 频道选中只需要这几个字段，方便单测与各处复用。 */
export interface CandidateChannel {
  id: string;
  channelType?: "text" | "voice";
  isPrivate?: boolean;
}

/** 频道页当前频道：显式选中的频道 > 首个文字频道 > 首个频道。 */
export function pickVisibleChannel<T extends CandidateChannel>(
  visible: readonly T[],
  activeId?: string | null,
): T | null {
  return (
    visible.find((c) => c.id === activeId) ??
    visible.find((c) => c.channelType !== "voice") ??
    visible[0] ??
    null
  );
}

/**
 * 同步完成后的初始频道 ID：公开文字频道 > 任意文字频道 > 服务端首条频道。
 * 只有社群完全没有文字频道时才会回落到语音频道，避免成员（尤其是刚通过邀请码入群的新成员）
 * 一进来就停在语音频道上。
 */
export function pickInitialChannelId(channels: readonly CandidateChannel[]): string {
  const chosen =
    channels.find((c) => c.channelType !== "voice" && !c.isPrivate) ??
    channels.find((c) => c.channelType !== "voice") ??
    channels[0];
  return chosen?.id ?? "";
}
