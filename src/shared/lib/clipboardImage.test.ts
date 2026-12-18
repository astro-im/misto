/** 剪贴板图片解析单测：items/files 兼容、去重与截图文件名补全。 */
import { describe, expect, it } from "vitest";
import { getClipboardImageFiles, normalizeClipboardImageFile } from "./clipboardImage";

const LAST_MODIFIED = 1_760_000_000_000;

function imageFile(name: string, type = "image/png", lastModified = LAST_MODIFIED): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type, lastModified });
}

function fileItem(file: File) {
  return { kind: "file", type: file.type, getAsFile: () => file };
}

describe("getClipboardImageFiles", () => {
  it("collects image files from clipboard items and ignores text entries", () => {
    const image = imageFile("image.png");
    expect(
      getClipboardImageFiles({
        items: [
          { kind: "string", type: "text/plain", getAsFile: () => null },
          fileItem(image),
        ],
        files: [],
      }),
    ).toEqual([image]);
  });

  it("falls back to clipboard files when items are unavailable", () => {
    const image = imageFile("screenshot.png");
    expect(getClipboardImageFiles({ files: [image] })).toEqual([image]);
  });

  it("deduplicates the same image exposed by both items and files", () => {
    const image = imageFile("image.png");
    expect(
      getClipboardImageFiles({ items: [fileItem(image)], files: [image] }),
    ).toEqual([image]);
  });

  it("prefers items so one screenshot is never queued twice", () => {
    const fromItems = imageFile("image.png");
    const sameShotFromFiles = imageFile("image.png", "image/png", LAST_MODIFIED + 1);
    expect(
      getClipboardImageFiles({ items: [fileItem(fromItems)], files: [sameShotFromFiles] }),
    ).toEqual([fromItems]);
  });

  it("keeps every distinct image when several are pasted together", () => {
    const first = imageFile("a.png");
    const second = imageFile("b.png");
    expect(getClipboardImageFiles({ files: [first, second] })).toEqual([first, second]);
  });

  it("ignores non-image files", () => {
    const pdf = new File([new Uint8Array([1])], "doc.pdf", { type: "application/pdf" });
    expect(getClipboardImageFiles({ items: [fileItem(pdf)], files: [pdf] })).toEqual([]);
  });

  it("returns an empty list for a missing clipboard payload", () => {
    expect(getClipboardImageFiles(null)).toEqual([]);
    expect(getClipboardImageFiles(undefined)).toEqual([]);
  });
});

describe("normalizeClipboardImageFile", () => {
  it("keeps a named image untouched", () => {
    const image = imageFile("image.png");
    expect(normalizeClipboardImageFile(image)).toBe(image);
  });

  it("fills a timestamped file name for screenshots without one", () => {
    const image = imageFile("", "image/png");
    const normalized = normalizeClipboardImageFile(image, new Date(2026, 11, 11, 9, 50, 12));
    expect(normalized).not.toBe(image);
    expect(normalized.name).toBe("screenshot-20261211-095012.png");
    expect(normalized.type).toBe("image/png");
    expect(normalized.lastModified).toBe(LAST_MODIFIED);
  });

  it("infers the MIME type from the extension when the browser omits it", () => {
    const image = imageFile("photo.JPG", "");
    const normalized = normalizeClipboardImageFile(image);
    expect(normalized.name).toBe("photo.JPG");
    expect(normalized.type).toBe("image/jpeg");
  });

  it("defaults to PNG for anonymous screenshots without any type", () => {
    const image = imageFile("", "");
    const normalized = normalizeClipboardImageFile(image, new Date(2026, 0, 2, 3, 4, 5));
    expect(normalized.name).toBe("screenshot-20260102-030405.png");
    expect(normalized.type).toBe("image/png");
  });
});
