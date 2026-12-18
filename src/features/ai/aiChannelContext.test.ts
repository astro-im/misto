import { describe, expect, it } from "vitest";
import {
  buildAiTurnsFromMessages,
  buildScopedChannelSkillPrompt,
  canReuseLocalChannelMessages,
  resolveTargetAiTextChannel,
} from "./aiChannelContext";

describe("aiChannelContext", () => {
  const channels = [
    { id: "ch-voice-1", name: "语音大厅", channelType: "voice" as const, isPrivate: false },
    { id: "ch-text-1", name: "综合大厅", channelType: "text" as const, isPrivate: false },
    { id: "ch-text-2", name: "技术沉淀", channelType: "text" as const, isPrivate: false },
  ];

  it("refuses to reuse local channelMessagesAtom when ownerChannelId belongs to another channel", () => {
    expect(canReuseLocalChannelMessages("ch-text-2", "ch-text-1")).toBe(false);
    expect(canReuseLocalChannelMessages("ch-text-2", "")).toBe(false);
    expect(canReuseLocalChannelMessages("ch-text-2", "ch-text-2")).toBe(true);
  });

  it("resolves target text channel safely across voice tab, hub view, and explicit triggers", () => {
    // 大厅页未显式指定频道时拒绝盲读后台残留频道
    expect(
      resolveTargetAiTextChannel({
        channels,
        activeChannelId: "ch-text-1",
        hubOpen: true,
      }),
    ).toBeNull();

    // 从语音房页签唤起时，自动回落到首个文字频道而非语音频道
    expect(
      resolveTargetAiTextChannel({
        channels,
        activeChannelId: "ch-voice-1",
        hubOpen: false,
      }),
    ).toEqual({ id: "ch-text-1", name: "综合大厅" });

    // 显式在 #技术沉淀 顶栏点击时精确锁定 #技术沉淀
    expect(
      resolveTargetAiTextChannel({
        channels,
        activeChannelId: "ch-text-1",
        explicitChannelId: "ch-text-2",
        explicitChannelName: "技术沉淀",
      }),
    ).toEqual({ id: "ch-text-2", name: "技术沉淀" });
  });

  it("filters out recalled messages and image placeholders when building recentTurns", () => {
    const turns = buildAiTurnsFromMessages([
      { authorId: "u1", author: "Alice", text: "[图片]", isImage: true, sentAtMs: 100 },
      { authorId: "u2", author: "Bob", text: "撤回的旧话", recalled: true, sentAtMs: 200 },
      { authorId: "u3", author: "Carol", text: "  今晚实测 WebSocket 重连退避很稳  ", sentAtMs: 300 },
    ]);

    expect(turns).toEqual([
      {
        senderId: "u3",
        senderName: "Carol",
        role: 0,
        content: "今晚实测 WebSocket 重连退避很稳",
        sendTime: 300,
      },
    ]);
  });

  it("injects strict channel scope guard into skill prompt", () => {
    const prompt = buildScopedChannelSkillPrompt("chatToPost", "技术沉淀");
    expect(prompt).toContain("【#技术沉淀】");
    expect(prompt).toContain("忽略任何历史记忆摘要");
  });
});
