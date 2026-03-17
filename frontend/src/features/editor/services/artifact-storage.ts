/**
 * MinIO プロキシ経由でメディアを配信する URL を返す。
 * レガシー互換用。新規コードでは署名付き URL を使う。
 */
export function getStorageProxyUrl(objectKey: string): string {
  return `/api/v1/storage/media?key=${encodeURIComponent(objectKey)}`;
}

export type UploadSubDir = "media" | "audio" | "fonts";

/**
 * メディアファイルを MinIO にアップロードし、署名付き GET URL を返す。
 * サーバー側で認証・objectKey 生成・署名 URL 発行を行う。
 * projectId が渡されない場合（スクラッチモード）は null を返す。
 */
export async function uploadToArtifactStorage(
  file: File,
  projectId: string | null,
  subDir: UploadSubDir = "media",
): Promise<{ objectKey: string, url: string } | null> {
  if (!projectId)
    return null;

  // サーバーに objectKey 生成 + 署名 URL 発行を依頼
  const initRes = await fetch("/api/v1/storage/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      project_id: projectId,
      sub_dir: subDir,
      file_name: file.name,
      content_type: file.type,
    }),
  });

  if (!initRes.ok)
    return null;

  const { object_key: objectKey, put_url: putUrl, get_url: getUrl } = await initRes.json() as {
    object_key: string
    put_url: string
    get_url: string | null
  };

  // MinIO へ直接アップロード
  const uploadRes = await fetch(putUrl, {
    method: "PUT",
    body: file,
    headers: { "Content-Type": file.type },
  });

  if (!uploadRes.ok)
    return null;

  return {
    objectKey,
    url: getUrl ?? getStorageProxyUrl(objectKey),
  };
}
