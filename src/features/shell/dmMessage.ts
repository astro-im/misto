/** 私聊历史行 → DmMessage：统一处理图片、撤回与 NET_CALL 通话记录，避免三处映射各写一套。 */
import type { DmMessage } from "@/features/cosmos/model/mistoStore";
import type { LocaleCode } from "@/shared/state/appAtoms";
import { extractImagePayload, extractPayloadText, formatShortTime } from "@/adapters/sdk/mistoSdkSync";
import { formatMessagePreview } from "@/shared/lib/formatMessagePreview";
import { extractReplyFromPayload } from "@/shared/lib/messageReply";
import { parseCallRecord } from "@/shared/lib/callRecord";
import type { DmHistoryRow } from "./dmHistory";

export function dmMessageFromRow(
  row: DmHistoryRow,
  myUserId: string,
  locale: LocaleCode,
): DmMessage {
  // 通话记录没有 content，extractPayloadText 会按 NET_CALL 生成“语音通话 · …”文案。
  const call = row.recalled ? null : parseCallRecord(row.payload);
  const imgMeta = row.recalled || call ? {} : extractImagePayload(row.payload);
  const replyMeta = row.recalled || call ? {} : extractReplyFromPayload(row.payload, row.preview);
  const rawText = row.recalled ? "消息已撤回" : extractPayloadText(row.payload, row.preview);
  return {
    id: row.serverMsgId || row.clientMsgId || `dm_${row.conversationSeq ?? Date.now()}`,
    serverMsgId: row.serverMsgId,
    seq: row.conversationSeq,
    sentAtMs: row.sentAtMs || undefined,
    from: (row.senderUserId === myUserId ? "me" : "peer") as "me" | "peer",
    text: imgMeta.imageUrl ? formatMessagePreview("[图片]", locale) : rawText,
    ...(replyMeta.quote ? { quote: replyMeta.quote } : {}),
    ...(replyMeta.replyToId ? { replyToId: replyMeta.replyToId } : {}),
    ...imgMeta,
    time: formatShortTime(row.sentAtMs),
    recalled: Boolean(row.recalled),
    ...(call ? { callKind: call.kind, callStatus: call.status } : {}),
  };
}
