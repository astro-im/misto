"use client";
/** 按会话隔离输入框草稿：同一时刻只影响当前会话，切回原会话仍保留未发送内容。 */
import { useCallback, useState } from "react";
import {
  readConversationDraft,
  writeConversationDraft,
  type ConversationDraftMap,
  type ConversationDraftUpdater,
} from "./conversationDraft";

export interface ConversationDraftHandle {
  draft: string;
  setDraft: (updater: ConversationDraftUpdater) => void;
}

export function useConversationDraft(conversationKey: string): ConversationDraftHandle {
  const [drafts, setDrafts] = useState<ConversationDraftMap>({});
  const draft = readConversationDraft(drafts, conversationKey);

  const setDraft = useCallback(
    (updater: ConversationDraftUpdater) => {
      setDrafts((previous) => writeConversationDraft(previous, conversationKey, updater));
    },
    [conversationKey],
  );

  return { draft, setDraft };
}
