/** 频道默认选中回归测试：进入社群默认落在文字频道，语音频道只能由用户显式选择。 */
import { describe, expect, it } from "vitest";
import { pickInitialChannelId, pickVisibleChannel } from "./channelSelection";

const text = { id: "ch-text", channelType: "text" as const, isPrivate: false };
const textPrivate = { id: "ch-text-private", channelType: "text" as const, isPrivate: true };
const voice = { id: "ch-voice", channelType: "voice" as const, isPrivate: false };

describe("pickInitialChannelId", () => {
  it("prefers the first public text channel even when the server lists voice first", () => {
    expect(pickInitialChannelId([voice, text])).toBe("ch-text");
  });

  it("falls back to a private text channel before touching a voice channel", () => {
    expect(pickInitialChannelId([voice, textPrivate])).toBe("ch-text-private");
  });

  it("only uses the voice channel when the community has no text channel at all", () => {
    expect(pickInitialChannelId([voice])).toBe("ch-voice");
    expect(pickInitialChannelId([])).toBe("");
  });
});

describe("pickVisibleChannel", () => {
  it("keeps the channel the user explicitly selected", () => {
    expect(pickVisibleChannel([text, voice], "ch-voice")?.id).toBe("ch-voice");
  });

  it("never silently lands on a voice channel when the stored channel is not visible", () => {
    expect(pickVisibleChannel([voice, text], "ch-text-private")?.id).toBe("ch-text");
  });

  it("ignores inaccessible text channels that were filtered out of the visible list", () => {
    expect(pickVisibleChannel([voice], "ch-text-private")?.id).toBe("ch-voice");
    expect(pickVisibleChannel([], "ch-text")).toBeNull();
  });
});
