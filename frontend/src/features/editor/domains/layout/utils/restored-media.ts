import type { MediaItem } from "../../../types";
import type { CustomFontOption } from "../../panels/components/panel-text";

type RestorableWorkspaceFile = {
  path: string
  dataUrl: string
  mimeType?: string
  storageObjectKey?: string
};

type MetadataElement = {
  src: string
  preload?: string
  duration: number
  onloadedmetadata: null | (() => void)
  onerror: null | (() => void)
};

type MetadataVideoElement = MetadataElement & {
  videoWidth?: number
  videoHeight?: number
};

type CreateMediaElement = (tag: "video" | "audio") => MetadataElement | MetadataVideoElement;

type RestoreWorkspaceAssetsDeps = {
  createMediaElement?: CreateMediaElement
  createMediaId?: () => string
  createFontId?: (label: string) => string
};

const DEFAULT_ASPECT_RATIO = "16:9";
const DEFAULT_IMAGE_DURATION = 5;

function defaultCreateMediaId(): string {
  return `media-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function defaultCreateFontId(label: string): string {
  return `font-${Date.now()}-${label.replace(/\s+/g, "-")}`;
}

function defaultCreateMediaElement(tag: "video" | "audio"): MetadataElement | MetadataVideoElement {
  return document.createElement(tag) as unknown as MetadataElement | MetadataVideoElement;
}

function labelFromPath(path: string): string {
  return path.split("/").pop() ?? path;
}

function inferMediaType(file: RestorableWorkspaceFile): MediaItem["type"] {
  if (file.path.startsWith("public/audio/") || file.mimeType?.startsWith("audio/"))
    return "audio";
  if (file.mimeType?.startsWith("video/"))
    return "video";
  return "image";
}

function buildBaseMediaItem(file: RestorableWorkspaceFile, createMediaId: () => string): MediaItem {
  const type = inferMediaType(file);
  return {
    id: createMediaId(),
    url: file.dataUrl,
    prompt: labelFromPath(file.path),
    duration: type === "image" ? DEFAULT_IMAGE_DURATION : 0,
    aspectRatio: DEFAULT_ASPECT_RATIO,
    status: "ready",
    type,
    objectKey: file.storageObjectKey,
  };
}

async function resolveMediaMetadata(
  file: RestorableWorkspaceFile,
  createMediaId: () => string,
  createMediaElement: CreateMediaElement,
): Promise<MediaItem> {
  const base = buildBaseMediaItem(file, createMediaId);
  if (base.type === "image")
    return base;

  return await new Promise<MediaItem>((resolve) => {
    const element = createMediaElement(base.type as "video" | "audio") as MetadataElement | MetadataVideoElement;
    const cleanup = () => {
      element.onloadedmetadata = null;
      element.onerror = null;
    };

    element.preload = "metadata";
    element.onloadedmetadata = () => {
      cleanup();
      const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0;
      if (base.type === "video") {
        const videoEl = element as MetadataVideoElement;
        const width = typeof videoEl.videoWidth === "number" ? videoEl.videoWidth : 0;
        const height = typeof videoEl.videoHeight === "number" ? videoEl.videoHeight : 0;
        resolve({
          ...base,
          duration,
          aspectRatio: width > 0 && height > 0 ? `${width}:${height}` : DEFAULT_ASPECT_RATIO,
          resolution: width > 0 && height > 0 ? { width, height } : undefined,
        });
        return;
      }
      resolve({
        ...base,
        duration,
      });
    };
    element.onerror = () => {
      cleanup();
      resolve(base);
    };
    element.src = file.dataUrl;
  });
}

export function getMediaRestoreIdentity(media: Pick<MediaItem, "objectKey" | "type" | "url" | "prompt">): string {
  return media.objectKey ?? `${media.type}:${media.url}:${media.prompt}`;
}

export async function restoreWorkspaceAssets(
  files: Iterable<RestorableWorkspaceFile>,
  deps: RestoreWorkspaceAssetsDeps = {},
): Promise<{ media: MediaItem[], fonts: CustomFontOption[] }> {
  const createMediaId = deps.createMediaId ?? defaultCreateMediaId;
  const createFontId = deps.createFontId ?? defaultCreateFontId;
  const createMediaElement = deps.createMediaElement ?? defaultCreateMediaElement;

  const mediaPromises: Array<Promise<MediaItem>> = [];
  const fonts: CustomFontOption[] = [];

  for (const file of files) {
    if (!file.dataUrl)
      continue;

    if (file.path.startsWith("public/media/") || file.path.startsWith("public/audio/")) {
      mediaPromises.push(resolveMediaMetadata(file, createMediaId, createMediaElement));
      continue;
    }

    if (file.path.startsWith("public/fonts/")) {
      const fileName = labelFromPath(file.path);
      const label = fileName.replace(/\.(?:ttf|otf|woff2?)$/i, "").trim() || "Custom Font";
      fonts.push({
        id: createFontId(label),
        label,
        fontFamily: `"${label}", sans-serif`,
        objectUrl: file.dataUrl,
      });
    }
  }

  return {
    media: await Promise.all(mediaPromises),
    fonts,
  };
}
