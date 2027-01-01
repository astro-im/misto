/** 个人资料更新与头像上传桥接单测。 */
import { describe, expect, it, vi } from "vitest";
import type { IMClient } from "@astro/sdk/browser";
import {
  bridgeUpdateNickname,
  bridgeUpdateProfile,
  bridgeUploadAvatar,
} from "./mistoBridge";

describe("bridgeUploadAvatar", () => {
  it("uploads via attachment.uploadAvatar and returns url directly", async () => {
    const uploadAvatar = vi.fn(async () => ({
      attachmentId: "att-1",
      url: "https://cdn.example.com/avatar.png",
    }));
    const getPreviewUrl = vi.fn(async () => "https://cdn.example.com/fallback.png");
    const client = {
      attachment: { uploadAvatar, getPreviewUrl },
    } as unknown as IMClient;
    const file = new File(["img"], "me.png", { type: "image/png" });

    const url = await bridgeUploadAvatar(client, file);
    expect(url).toBe("https://cdn.example.com/avatar.png");
    expect(uploadAvatar).toHaveBeenCalledWith(file, {
      fileName: "me.png",
      mimeType: "image/png",
    });
    expect(getPreviewUrl).not.toHaveBeenCalled();
  });

  it("falls back to getPreviewUrl when url and previewUrl are empty", async () => {
    const uploadAvatar = vi.fn(async () => ({ attachmentId: "att-2" }));
    const getPreviewUrl = vi.fn(async () => "https://cdn.example.com/preview.png");
    const client = {
      attachment: { uploadAvatar, getPreviewUrl },
    } as unknown as IMClient;
    const file = new File(["img"], "me.webp", { type: "image/webp" });

    const url = await bridgeUploadAvatar(client, file);
    expect(url).toBe("https://cdn.example.com/preview.png");
    expect(getPreviewUrl).toHaveBeenCalledWith("att-2");
  });

  it("throws when no valid avatar url can be resolved", async () => {
    const client = {
      attachment: {
        uploadAvatar: vi.fn(async () => ({ attachmentId: "att-3" })),
        getPreviewUrl: vi.fn(async () => ""),
      },
    } as unknown as IMClient;
    const file = new File(["img"], "me.jpg", { type: "image/jpeg" });

    await expect(bridgeUploadAvatar(client, file)).rejects.toThrow("未获取到有效的头像地址");
  });
});

describe("bridgeUpdateProfile", () => {
  it("submits trimmed profile fields and returns normalized result", async () => {
    const updateUserInfo = vi.fn(async (updates: Record<string, unknown>) => ({
      userId: "u1",
      ...updates,
    }));
    const client = { user: { updateUserInfo } } as unknown as IMClient;

    const saved = await bridgeUpdateProfile(client, {
      nickname: "  新昵称  ",
      avatar: " https://cdn.example.com/a.png ",
      signature: "  热爱开源  ",
      sex: 1,
      region: "  上海  ",
    });

    expect(updateUserInfo).toHaveBeenCalledWith({
      nickname: "新昵称",
      avatar: "https://cdn.example.com/a.png",
      signature: "热爱开源",
      sex: 1,
      region: "上海",
    });
    expect(saved).toEqual({
      nickname: "新昵称",
      avatar: "https://cdn.example.com/a.png",
      signature: "热爱开源",
      sex: 1,
      region: "上海",
    });
  });

  it("returns normalized updates in offline mode when client is null", async () => {
    const saved = await bridgeUpdateProfile(null, {
      nickname: " 本地预览 ",
      signature: " 签名 ",
      sex: 2,
      region: " 北京 ",
    });
    expect(saved).toEqual({
      nickname: "本地预览",
      signature: "签名",
      sex: 2,
      region: "北京",
    });
  });

  it("keeps bridgeUpdateNickname compatible", async () => {
    const updateUserInfo = vi.fn(async (updates: Record<string, unknown>) => updates);
    const client = { user: { updateUserInfo } } as unknown as IMClient;
    await bridgeUpdateNickname(client, " 旧接口 ", " 签名 ");
    expect(updateUserInfo).toHaveBeenCalledWith({
      nickname: "旧接口",
      signature: "签名",
    });
  });
});
