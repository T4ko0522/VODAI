import type { MediaItem } from "../../../types";
import { getMediaUrl } from "../../../services/artifact-storage";

/**
 * timeline-data.ts の media[].url には object_key 文字列 (file_key) が埋め込まれている前提で、
 * Player 起動前や Render パイプラインの直前で「表示可能な URL」に解決する層。
 *
 * - objectKey を持たない entry（scratch モード等）は現在の url をそのまま通す。
 * - url が `artifacts/` など object_key 風の prefix 文字列であれば file_key とみなす。
 * - 既に `http(s)://` / `blob:` / `data:` などの実 URL が入っている場合はそのまま返す。
 */
export async function resolveMediaItemUrl(media: MediaItem): Promise<MediaItem> {
  const fileKey = resolveFileKey(media);
  if (!fileKey)
    return media;
  const url = await getMediaUrl(fileKey);
  return { ...media, url };
}

export async function resolveMediaItemUrls(media: MediaItem[]): Promise<MediaItem[]> {
  return Promise.all(media.map(resolveMediaItemUrl));
}

/**
 * MediaItem から file_key (object_key) を抽出する。
 * - `objectKey` フィールドが最優先
 * - url 自体が object_key 風文字列 (http/blob/data でない、かつ `/` を含む) ならそれを使用
 */
export function resolveFileKey(media: Pick<MediaItem, "objectKey" | "url">): string | null {
  if (media.objectKey)
    return media.objectKey;
  const url = media.url;
  if (!url)
    return null;
  if (isResolvedUrl(url))
    return null;
  if (!url.includes("/"))
    return null;
  return url;
}

function isResolvedUrl(url: string): boolean {
  return (
    url.startsWith("http://")
    || url.startsWith("https://")
    || url.startsWith("blob:")
    || url.startsWith("data:")
  );
}
