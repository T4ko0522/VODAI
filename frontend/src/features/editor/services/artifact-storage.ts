/**
 * MinIO プロキシ経由でメディアを配信する URL を返す。
 * 署名 URL と違い有効期限がないため、長時間の編集セッションでも安全に使える。
 */
export function getStorageProxyUrl(objectKey: string): string {
  return `/api/v1/storage/media?key=${encodeURIComponent(objectKey)}`;
}

export type UploadSubDir = "media" | "audio" | "fonts";

/**
 * メディアファイルを MinIO にアップロードし、プロキシ URL を返す。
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
    body: JSON.stringify({
      project_id: projectId,
      sub_dir: subDir,
      file_name: file.name,
      content_type: file.type,
    }),
  });

  if (!initRes.ok)
    return null;

  const { object_key: objectKey, put_url: putUrl } = await initRes.json() as {
    object_key: string
    put_url: string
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
    url: getStorageProxyUrl(objectKey),
  };
}
