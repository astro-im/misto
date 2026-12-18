/** 聊天输入框的剪贴板图片解析：兼容 items / files 两种暴露方式，并为截图补全缺失的文件名与 MIME。 */

const IMAGE_MIME_RE = /^image\//i;

const IMAGE_EXTENSION_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
  svg: "image/svg+xml",
};

const IMAGE_MIME_EXTENSION: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/bmp": "bmp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/svg+xml": "svg",
};

/** 只依赖 ClipboardEvent.clipboardData 里的这两个字段，便于单测构造真实浏览器之外的数据。 */
interface ClipboardImageItem {
  readonly kind: string;
  readonly type: string;
  getAsFile(): File | null;
}

export interface ClipboardImageSource {
  readonly items?: ArrayLike<ClipboardImageItem> | null;
  readonly files?: ArrayLike<File> | null;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function isImageFile(file: File): boolean {
  return IMAGE_MIME_RE.test(file.type) || Boolean(IMAGE_EXTENSION_MIME[extensionOf(file.name)]);
}

function fileKey(file: File): string {
  return `${file.type}|${file.name}|${file.size}|${file.lastModified}`;
}

/** 提取剪贴板中的图片文件；同一张图同时出现在 items 与 files 时只保留一份。 */
export function getClipboardImageFiles(source?: ClipboardImageSource | null): File[] {
  if (!source) return [];
  const files: File[] = [];
  const seen = new Set<string>();
  const push = (file: File | null) => {
    if (!file || !isImageFile(file)) return;
    const key = fileKey(file);
    if (seen.has(key)) return;
    seen.add(key);
    files.push(file);
  };

  for (const item of Array.from(source.items ?? [])) {
    // 截图走的是 kind=file；具体是不是图片交由 isImageFile 判断（兼容个别浏览器 type 为空）
    if (item.kind !== "file") continue;
    push(item.getAsFile());
  }
  // items 能拿到图片时不再读 files：两者通常是同一文件的两种视图，避免同一张截图被发送两次
  if (files.length > 0) return files;
  // 部分浏览器（Safari / Firefox）只暴露 files，或 items 里拿不到 File
  for (const file of Array.from(source.files ?? [])) {
    push(file);
  }
  return files;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function timestampSuffix(now: Date): string {
  return (
    `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}` +
    `-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
  );
}

function extensionForMime(type: string): string {
  const known = IMAGE_MIME_EXTENSION[type.toLowerCase()];
  if (known) return known;
  const subtype = type.split("/")[1]?.replace(/[^a-z0-9]/gi, "").toLowerCase() || "";
  return subtype || "png";
}

/**
 * 截图粘贴常得到空文件名的 File，直接上传会让消息元数据里没有名字；
 * 这里补上时间戳文件名，并在浏览器没给 MIME 时按扩展名推断。
 */
export function normalizeClipboardImageFile(file: File, now: Date = new Date()): File {
  const name = file.name.trim();
  const type = file.type.trim();
  const inferredType = IMAGE_MIME_RE.test(type)
    ? type
    : IMAGE_EXTENSION_MIME[extensionOf(name)] || "image/png";
  const inferredName =
    name || `screenshot-${timestampSuffix(now)}.${extensionForMime(inferredType)}`;

  if (inferredName === file.name && inferredType === file.type) return file;
  return new File([file], inferredName, {
    type: inferredType,
    lastModified: file.lastModified,
  });
}
