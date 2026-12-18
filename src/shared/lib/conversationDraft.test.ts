/** 会话级草稿回归测试：不同频道/私聊的未发送文字互不串台。 */
import { describe, expect, it } from "vitest";
import { readConversationDraft, writeConversationDraft } from "./conversationDraft";

describe("conversation drafts", () => {
  it("keeps drafts isolated per conversation", () => {
    const drafts = writeConversationDraft({}, "channel-a", "频道 A 的草稿");
    expect(readConversationDraft(drafts, "channel-a")).toBe("频道 A 的草稿");
    expect(readConversationDraft(drafts, "channel-b")).toBe("");
  });

  it("applies updater functions only to the current conversation", () => {
    const base = writeConversationDraft({ "dm-1": "你好" }, "dm-2", "在吗");
    const updated = writeConversationDraft(base, "dm-2", (previous) => `${previous}？`);
    expect(readConversationDraft(updated, "dm-2")).toBe("在吗？");
    expect(readConversationDraft(updated, "dm-1")).toBe("你好");
    expect(base).toEqual({ "dm-1": "你好", "dm-2": "在吗" });
  });

  it("clears only the sent conversation and keeps the others intact", () => {
    const base = { a: "A", b: "B" };
    const afterSend = writeConversationDraft(base, "a", "");
    expect(readConversationDraft(afterSend, "a")).toBe("");
    expect(readConversationDraft(afterSend, "b")).toBe("B");
    expect(base).toEqual({ a: "A", b: "B" });
  });

  it("ignores writes when there is no active conversation", () => {
    const base = { a: "A" };
    expect(writeConversationDraft(base, "", "lost")).toBe(base);
    expect(readConversationDraft(base, "")).toBe("");
  });

  it("does not allocate a new map when nothing changes", () => {
    const base = { a: "A" };
    expect(writeConversationDraft(base, "a", "A")).toBe(base);
    expect(writeConversationDraft(base, "a", "")).not.toBe(base);
  });
});
