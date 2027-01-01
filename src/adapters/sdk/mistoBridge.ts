/** 业务动作到 @astro/sdk 的真实强类型桥接：在线时调用真实 SDK，未登录时保持本地预览降级。 */
import type { IMClient } from "@astro/sdk/browser";

const COMPLAINT_TYPE_MAP: Record<string, number> = {
  "人身攻击 / 骚扰": 0,
  "涉嫌诈骗 / 引流转账": 1,
  "垃圾广告 / 刷屏": 2,
  "色情低俗内容": 3,
  "违法违规内容": 4,
  "其他违规问题": 5,
};

export interface BridgeReportInput {
  kind: "user" | "community" | "app";
  label: string;
  targetId?: string;
  reason: string;
  note?: string;
  evidenceImages?: string[];
  messageIds?: string[];
}

export function createRequestId(prefix = "req"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function bridgeTranslate(
  client: IMClient | null,
  content: string,
  targetLang: string,
): Promise<string> {
  if (!client) {
    return `（译文预览）${content}`;
  }
  const res = await client.translate.translate({ content, targetLang });
  return res.translatedText || content;
}

const REPORT_TIMEOUT_MS = 10_000;

export async function bridgeSubmitReport(
  client: IMClient | null,
  input: BridgeReportInput,
  requestOptions?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<{ complaintId?: string }> {
  if (!client) return {};
  const type = COMPLAINT_TYPE_MAP[input.reason] ?? 5;
  const description = [input.label, input.note?.trim()].filter(Boolean).join(" | ").slice(0, 480);
  const commonOptions = {
    type,
    description,
    ...(input.evidenceImages?.length
      ? {
          evidences: input.evidenceImages
            .slice(0, 9)
            .map((url) => ({ type: 0 as const, url })),
        }
      : {}),
    ...(input.messageIds?.length ? { messageIds: input.messageIds } : {}),
  };
  const rpcOpts = {
    timeoutMs: requestOptions?.timeoutMs ?? REPORT_TIMEOUT_MS,
    ...(requestOptions?.signal ? { signal: requestOptions.signal } : {}),
  };

  const res =
    input.kind === "user" && input.targetId?.trim()
      ? await client.complaint.reportUser(input.targetId.trim(), commonOptions, rpcOpts)
      : input.kind === "community" && input.targetId?.trim()
        ? await client.complaint.reportCommunity(input.targetId.trim(), commonOptions, rpcOpts)
        : await client.complaint.reportApp(commonOptions, rpcOpts);

  return { complaintId: res?.complaintId };
}

export interface UserProfileUpdateInput {
  nickname?: string;
  avatar?: string;
  signature?: string;
  sex?: number;
  region?: string;
}

export async function bridgeUploadAvatar(
  client: IMClient,
  file: File,
): Promise<string> {
  const up = await client.attachment.uploadAvatar(file, {
    fileName: file.name,
    mimeType: file.type,
  });
  const url =
    up.url || up.previewUrl || (await client.attachment.getPreviewUrl(up.attachmentId));
  if (!url) {
    throw new Error("未获取到有效的头像地址");
  }
  return url;
}

export async function bridgeUpdateProfile(
  client: IMClient | null,
  input: UserProfileUpdateInput,
): Promise<UserProfileUpdateInput> {
  const updates: UserProfileUpdateInput = {};
  if (input.nickname !== undefined) updates.nickname = input.nickname.trim();
  if (input.avatar !== undefined) updates.avatar = input.avatar.trim();
  if (input.signature !== undefined) updates.signature = input.signature.trim();
  if (input.sex !== undefined) updates.sex = input.sex;
  if (input.region !== undefined) updates.region = input.region.trim();

  if (!client) return updates;
  const updated = await client.user.updateUserInfo(updates);
  return {
    nickname: updated?.nickname?.trim() || updates.nickname,
    avatar: updated?.avatar !== undefined ? updated.avatar : updates.avatar,
    signature: updated?.signature !== undefined ? updated.signature : updates.signature,
    sex: typeof updated?.sex === "number" ? updated.sex : updates.sex,
    region: updated?.region !== undefined ? updated.region : updates.region,
  };
}

export async function bridgeUpdateNickname(
  client: IMClient | null,
  nickname: string,
  signature?: string,
): Promise<void> {
  await bridgeUpdateProfile(client, {
    nickname,
    ...(signature !== undefined ? { signature } : {}),
  });
}

export async function bridgeDeactivateAccount(
  client: IMClient | null,
  reason = "用户主动申请注销",
): Promise<void> {
  if (!client) return;
  await client.deactivate.request(reason);
}
