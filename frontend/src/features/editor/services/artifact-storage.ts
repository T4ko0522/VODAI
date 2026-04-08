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
/**
 * サーバーから受け取った PUT URL のオリジンを検証する。
 * 信頼できるオリジン (`/api/...` 同一オリジン or `NEXT_PUBLIC_STORAGE_ORIGIN`) のみ許可。
 */
function assertTrustedPutUrl(putUrl: string): URL {
  const parsed = new URL(putUrl, typeof window !== "undefined" ? window.location.origin : "http://localhost");
  const allowed = new Set<string>();
  if (typeof window !== "undefined") {
    allowed.add(window.location.origin);
  }
  const configured = process.env.NEXT_PUBLIC_STORAGE_ORIGIN;
  if (configured) {
    try {
      allowed.add(new URL(configured).origin);
    }
    catch {
      // 無効な設定は無視
    }
  }
  if (!allowed.has(parsed.origin)) {
    throw new Error(`untrusted put_url origin: ${parsed.origin}`);
  }
  return parsed;
}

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

  if (!initRes.ok) {
    throw new Error(`upload init failed: ${initRes.status} ${initRes.statusText}`);
  }

  const { object_key: objectKey, put_url: putUrl, get_url: getUrl } = await initRes.json() as {
    object_key: string
    put_url: string
    get_url: string | null
  };

  // 信頼できないオリジンへの PUT を防ぐ
  const verifiedPutUrl = assertTrustedPutUrl(putUrl);

  // MinIO へ直接アップロード
  const uploadRes = await fetch(verifiedPutUrl, {
    method: "PUT",
    body: file,
    headers: { "Content-Type": file.type },
  });

  if (!uploadRes.ok) {
    throw new Error(`upload PUT failed: ${uploadRes.status} ${uploadRes.statusText}`);
  }

  return {
    objectKey,
    url: getUrl ?? getStorageProxyUrl(objectKey),
  };
}
