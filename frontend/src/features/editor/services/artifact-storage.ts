export type UploadSubDir = "media" | "audio" | "fonts";

type SignedUrlResponse = {
  object_key: string
  method: "GET" | "PUT"
  expires_in: number
  url: string
};

type GetMediaUrlCacheEntry = {
  url: string
  // 期限切れとみなす epoch ms（署名発行時刻 + expiresIn * 0.8）
  staleAt: number
};

// 同一 objectKey の GET 署名 URL を TTL の 80% の間だけ再利用する。
// 目的: Remotion プレビューのように同じ media を短時間で複数回参照するケースでの再発行を抑える。
const getMediaUrlCache = new Map<string, GetMediaUrlCacheEntry>();

const DEFAULT_GET_EXPIRES_IN = 900;

/**
 * 指定 objectKey の GET 署名付き URL をサーバーから取得する。
 * 同一キーについては TTL の 80% 以内であれば前回の URL を再利用する。
 */
export async function getMediaUrl(
  objectKey: string,
  opts?: { expiresIn?: number },
): Promise<string> {
  if (!objectKey) {
    throw new Error("object_key is required");
  }
  const expiresIn = opts?.expiresIn ?? DEFAULT_GET_EXPIRES_IN;
  const now = Date.now();
  const cached = getMediaUrlCache.get(objectKey);
  if (cached && cached.staleAt > now) {
    return cached.url;
  }

  const res = await fetch("/api/v1/storage/signed-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      object_key: objectKey,
      method: "GET",
      expires_in: expiresIn,
    }),
  });

  if (!res.ok) {
    throw new Error(`signed-url request failed: ${res.status} ${res.statusText}`);
  }

  const payload = await res.json() as Partial<SignedUrlResponse>;
  if (!payload || typeof payload.url !== "string" || payload.url.length === 0) {
    throw new Error("signed-url response is invalid");
  }

  const effectiveExpires = typeof payload.expires_in === "number" ? payload.expires_in : expiresIn;
  getMediaUrlCache.set(objectKey, {
    url: payload.url,
    staleAt: now + Math.floor(effectiveExpires * 0.8 * 1000),
  });
  return payload.url;
}

/**
 * メディアファイルを MinIO にアップロードし、署名付き GET URL を返す。
 * サーバー側で認証・objectKey 生成・署名 URL 発行を行う。
 * projectId が渡されない場合（スクラッチモード）は null を返す。
 */
/**
 * サーバーから受け取った PUT URL のオリジンを検証する。
 * 信頼できるオリジン (`/api/...` 同一オリジン or `NEXT_PUBLIC_STORAGE_ORIGIN`) のみ許可。
 * 開発環境で MinIO が `127.0.0.1:9000` のように別オリジンになるため、
 * 許可したい MinIO のオリジンを `NEXT_PUBLIC_STORAGE_ORIGIN` に設定すること。
 */
function assertTrustedPutUrl(putUrl: string): URL {
  const parsed = new URL(putUrl, typeof window !== "undefined" ? window.location.origin : "http://localhost");
  const allowed = new Set<string>();
  if (typeof window !== "undefined") {
    allowed.add(window.location.origin);
  }
  const configured = process.env.NEXT_PUBLIC_STORAGE_ORIGIN;
  if (configured) {
    // silent-ignore すると設定ミスが上の "untrusted" エラーに化けて原因が追えないので、
    // ここは明示的に落とす。
    allowed.add(new URL(configured).origin);
  }
  if (!allowed.has(parsed.origin)) {
    const allowedList = Array.from(allowed).join(", ") || "(none)";
    throw new Error(
      `untrusted put_url origin: ${parsed.origin}. `
      + `Allowed: ${allowedList}. `
      + "Set NEXT_PUBLIC_STORAGE_ORIGIN to the MinIO origin if it differs from the app origin.",
    );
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

  // Step 1. サーバーに objectKey 発行と manifest 追加を依頼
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

  const { object_key: objectKey } = await initRes.json() as {
    object_key: string
  };

  // Step 2. signed-url エンドポイントから PUT 用署名 URL を取得
  const putUrl = await requestPutSignedUrl(objectKey, file.type);

  // 信頼できないオリジンへの PUT を防ぐ
  const verifiedPutUrl = assertTrustedPutUrl(putUrl);

  // Step 3. MinIO へ直接アップロード。
  // Cloudflare Tunnel 経由で散発的に 502/503/504 が返るため、一過性失敗は数回リトライする。
  await putWithRetry(verifiedPutUrl, file);

  // Step 4. 表示用 URL は signed-url エンドポイント経由で取得する。
  const url = await getMediaUrl(objectKey);
  return { objectKey, url };
}

// 一過性のゲートウェイエラーのみリトライする。4xx は永続的失敗とみなしリトライしない。
const PUT_RETRY_STATUS = new Set([502, 503, 504]);
const PUT_RETRY_MAX_ATTEMPTS = 3;
const PUT_RETRY_BASE_DELAY_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function putWithRetry(url: URL, file: File): Promise<void> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= PUT_RETRY_MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      if (res.ok) {
        return;
      }
      if (!PUT_RETRY_STATUS.has(res.status) || attempt === PUT_RETRY_MAX_ATTEMPTS) {
        throw new Error(`upload PUT failed: ${res.status} ${res.statusText}`);
      }
      lastError = new Error(`upload PUT transient ${res.status}`);
    }
    catch (error) {
      if (attempt === PUT_RETRY_MAX_ATTEMPTS) {
        throw error;
      }
      lastError = error;
    }
    // 指数バックオフ + 軽いジッタ (経路ガチャの再抽選を期待)
    const delay = PUT_RETRY_BASE_DELAY_MS * 2 ** (attempt - 1) + Math.floor(Math.random() * 200);
    await sleep(delay);
  }
  throw lastError instanceof Error ? lastError : new Error("upload PUT failed");
}

async function requestPutSignedUrl(objectKey: string, contentType: string): Promise<string> {
  const res = await fetch("/api/v1/storage/signed-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      object_key: objectKey,
      method: "PUT",
      content_type: contentType,
    }),
  });
  if (!res.ok) {
    throw new Error(`signed-url (PUT) request failed: ${res.status} ${res.statusText}`);
  }
  const payload = await res.json() as Partial<SignedUrlResponse>;
  if (!payload || typeof payload.url !== "string" || payload.url.length === 0) {
    throw new Error("signed-url (PUT) response is invalid");
  }
  return payload.url;
}
