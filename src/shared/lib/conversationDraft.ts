/** 会话级输入草稿：尚未发送的文字只属于当前频道/私聊，切换会话时互不影响。 */
export type ConversationDraftMap = Readonly<Record<string, string>>;

export type ConversationDraftUpdater = string | ((previous: string) => string);

/** 读取指定会话的草稿；没有会话或从未输入过时返回空字符串。 */
export function readConversationDraft(drafts: ConversationDraftMap, key: string): string {
  return key ? drafts[key] ?? "" : "";
}

/** 更新指定会话的草稿；清空时移除该会话，避免长期累积空条目。 */
export function writeConversationDraft(
  drafts: ConversationDraftMap,
  key: string,
  updater: ConversationDraftUpdater,
): ConversationDraftMap {
  if (!key) return drafts;
  const previous = drafts[key] ?? "";
  const next = typeof updater === "function" ? updater(previous) : updater;
  if (next === previous) return drafts;
  if (!next) {
    if (!(key in drafts)) return drafts;
    const cleared: Record<string, string> = { ...drafts };
    delete cleared[key];
    return cleared;
  }
  return { ...drafts, [key]: next };
}
