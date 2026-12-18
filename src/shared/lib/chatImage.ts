/** 聊天图片消息的下载源选择：优先原图，原图元数据不完整时退回单独加密的缩略图。 */
export interface ChatImageEncryption {
  algorithm: string;
  key: Uint8Array;
  iv: Uint8Array;
  mimeType?: string;
  ciphertextSha256?: Uint8Array;
}

export interface ChatImageAttachment {
  url: string;
  role: "originalUrl" | "thumbnailUrl";
  encryption?: ChatImageEncryption;
}

/** 单聊与频道共用：决定用原图还是缩略图解密，避免拿原图 URL 配缩略图密钥。 */
export function resolveChatImageAttachment(
  message: {
    imageUrl?: string;
    thumbnailUrl?: string;
    originalEncryption?: ChatImageEncryption;
    thumbnailEncryption?: ChatImageEncryption;
  },
): ChatImageAttachment | null {
  const original = message.imageUrl?.trim() || "";
  const thumbnail = message.thumbnailUrl?.trim() || "";
  if (!original && !thumbnail) return null;

  const useThumbnail =
    Boolean(thumbnail) &&
    (!original || (!message.originalEncryption && Boolean(message.thumbnailEncryption)));

  if (useThumbnail) {
    return {
      url: thumbnail,
      role: "thumbnailUrl",
      encryption: message.thumbnailEncryption ?? message.originalEncryption,
    };
  }

  return {
    url: original,
    role: "originalUrl",
    encryption: message.originalEncryption ?? message.thumbnailEncryption,
  };
}
