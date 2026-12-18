/** 私聊图片消息的下载源选择：与频道共用 shared/lib/chatImage 的同一套规则。 */
import type { DmMessage } from "@/features/cosmos/model/mistoStore";
import {
  resolveChatImageAttachment,
  type ChatImageAttachment,
} from "@/shared/lib/chatImage";

export type { ChatImageAttachment };
export type DmImageAttachment = ChatImageAttachment;

export function resolveDmImageAttachment(message: Pick<DmMessage, "imageUrl" | "thumbnailUrl" | "originalEncryption" | "thumbnailEncryption">): DmImageAttachment | null {
  return resolveChatImageAttachment(message);
}
