import { describe, expect, it, vi } from "vitest";
import {
  extractReplyFromPayload,
  findQuotedTargetMessage,
  formatReplyQuoteLabel,
  scrollChildIntoContainerCenter,
} from "./messageReply";

describe("messageReply", () => {
  it("extracts standard SDK REPLY payload fields including referenceMsgId and nested content", () => {
    const parsed = extractReplyFromPayload({
      referenceMsgId: "smsg_origin_42",
      referenceContent: "星海：今晚八点语音房见",
      replyContent: "收到，准时到！",
      referenceType: 0,
      messageType: 0,
      message: { content: "收到，准时到！" },
    });

    expect(parsed).toEqual({
      quote: "星海：今晚八点语音房见",
      replyToId: "smsg_origin_42",
      innerPayload: { content: "收到，准时到！" },
      bodyText: "收到，准时到！",
    });
  });

  it("extracts legacy Markdown '> Author：Snippet\\nBody' quotes cleanly", () => {
    const parsed = extractReplyFromPayload({
      content: "> 旧车站的钟：大家看看这张架构图\n画得很清晰！",
    });

    expect(parsed).toEqual({
      quote: "旧车站的钟：大家看看这张架构图",
      bodyText: "画得很清晰！",
    });
  });

  it("locates target message by exact replyToId first, and falls back to nearest preceding legacy quote match", () => {
    const messages = [
      { id: "m1", serverMsgId: "srv-1", author: "Alice", text: "第一条相同文案" },
      { id: "m2", serverMsgId: "srv-2", author: "Alice", text: "第一条相同文案" },
      { id: "m3", serverMsgId: "srv-3", author: "Bob", text: "好的" },
    ];

    // 精确 ID 定位到第一条而非第二条
    expect(
      findQuotedTargetMessage(messages, {
        replyToId: "srv-1",
        quote: "Alice：第一条相同文案",
        fromIndex: 2,
      })?.id,
    ).toBe("m1");

    // 无 replyToId 的历史消息逆序匹配最近一条（m2）
    expect(
      findQuotedTargetMessage(messages, {
        quote: formatReplyQuoteLabel("Alice", "第一条相同文案"),
        fromIndex: 2,
      })?.id,
    ).toBe("m2");
  });

  it("scrolls only the inner message container without calling scrollIntoView on ancestors", () => {
    const scrollToSpy = vi.fn();
    const scrollIntoViewSpy = vi.fn();
    const container = {
      scrollTop: 300,
      clientHeight: 400,
      getBoundingClientRect: () => ({ top: 64, height: 400 }),
      scrollTo: scrollToSpy,
    } as unknown as HTMLElement;
    const target = {
      getBoundingClientRect: () => ({ top: 214, height: 50 }),
      scrollIntoView: scrollIntoViewSpy,
    } as unknown as HTMLElement;

    scrollChildIntoContainerCenter(container, target, "smooth");

    // desiredTop = 300 + (214 - 64) - (400 - 50) / 2 = 300 + 150 - 175 = 275
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 275, behavior: "smooth" });
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
  });
});
