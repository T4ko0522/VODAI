import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import "server-only";

const MINIO_PUBLIC_URL = process.env.MINIO_PUBLIC_URL;
const MINIO_BUCKET = process.env.MINIO_BUCKET;
const MINIO_ENDPOINT = process.env.MINIO_ENDPOINT;
const MINIO_ACCESS_KEY = process.env.MINIO_ACCESS_KEY;
const MINIO_SECRET_KEY = process.env.MINIO_SECRET_KEY;
const MINIO_REGION = process.env.MINIO_REGION || "us-east-1";

function normalizeBaseUrl(url: string) {
  return url.replace(/\/+$/, "");
}

function createMinioClient() {
  if (!MINIO_ENDPOINT || !MINIO_ACCESS_KEY || !MINIO_SECRET_KEY) {
    return null;
  }

  return new S3Client({
    region: MINIO_REGION,
    endpoint: MINIO_ENDPOINT,
    credentials: {
      accessKeyId: MINIO_ACCESS_KEY,
      secretAccessKey: MINIO_SECRET_KEY,
    },
    forcePathStyle: true,
  });
}

export async function getMinioSignedUrl(params: {
  objectKey: string | null
  method: "GET" | "PUT"
  expiresIn?: number
  contentType?: string
}): Promise<string | null> {
  if (!params.objectKey || !MINIO_BUCKET) {
    return null;
  }

  const client = createMinioClient();
  if (!client) {
    return null;
  }

  const command = params.method === "PUT"
    ? new PutObjectCommand({
        Bucket: MINIO_BUCKET,
        Key: params.objectKey,
        ContentType: params.contentType,
      })
    : new GetObjectCommand({
        Bucket: MINIO_BUCKET,
        Key: params.objectKey,
      });

  return await getSignedUrl(client, command, {
    expiresIn: params.expiresIn ?? 900,
  });
}

/**
 * 公開URLが設定されている場合のみ URL を組み立てる。
 * 署名URLが使えない環境向けのフォールバック用。
 */
export function buildMinioObjectUrl(objectKey: string | null): string | null {
  if (!objectKey || !MINIO_PUBLIC_URL || !MINIO_BUCKET) {
    return null;
  }

  const base = normalizeBaseUrl(MINIO_PUBLIC_URL);
  return `${base}/${MINIO_BUCKET}/${objectKey}`;
}

/**
 * MinIO にオブジェクトをアップロードする。
 * 未設定時や送信失敗時は throw する（呼び出し元で catch して 500 等を返す想定）。
 */
export async function uploadToMinio(params: {
  objectKey: string
  body: Uint8Array
  contentType: string
}): Promise<void> {
  if (!MINIO_BUCKET) {
    throw new Error("MinIO: MINIO_BUCKET is not set");
  }

  const client = createMinioClient();
  if (!client) {
    throw new Error(
      "MinIO: not configured (MINIO_ENDPOINT, MINIO_ACCESS_KEY, MINIO_SECRET_KEY are required)",
    );
  }

  const command = new PutObjectCommand({
    Bucket: MINIO_BUCKET,
    Key: params.objectKey,
    Body: params.body,
    ContentType: params.contentType,
  });

  await client.send(command);
}

/**
 * MinIO からオブジェクトをテキストとして読み込む。
 * オブジェクトが存在しない場合は null を返す。
 * それ以外のエラーは throw する（呼び出し元で catch して 500 等を返す想定）。
 */
export async function readTextFromMinio(objectKey: string): Promise<string | null> {
  if (!MINIO_BUCKET) {
    return null;
  }

  const client = createMinioClient();
  if (!client) {
    return null;
  }

  try {
    const command = new GetObjectCommand({
      Bucket: MINIO_BUCKET,
      Key: objectKey,
    });
    const response = await client.send(command);
    if (!response.Body) {
      return null;
    }
    return await response.Body.transformToString("utf-8");
  }
  catch (error) {
    if (
      error instanceof Error
      && (error.name === "NoSuchKey" || error.name === "NotFound")
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * MinIO からオブジェクトをバイナリとして読み込む。
 * オブジェクトが存在しない場合は null を返す。
 * それ以外のエラーは throw する（呼び出し元で catch して 500 等を返す想定）。
 */
export async function readBinaryFromMinio(objectKey: string): Promise<Uint8Array | null> {
  if (!MINIO_BUCKET) {
    return null;
  }

  const client = createMinioClient();
  if (!client) {
    return null;
  }

  try {
    const command = new GetObjectCommand({
      Bucket: MINIO_BUCKET,
      Key: objectKey,
    });
    const response = await client.send(command);
    if (!response.Body) {
      return null;
    }
    return await response.Body.transformToByteArray();
  }
  catch (error) {
    if (
      error instanceof Error
      && (error.name === "NoSuchKey" || error.name === "NotFound")
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * MinIO からオブジェクトを削除する。
 */
export async function deleteFromMinio(objectKey: string): Promise<boolean> {
  if (!MINIO_BUCKET) {
    return false;
  }

  const client = createMinioClient();
  if (!client) {
    return false;
  }

  const command = new DeleteObjectCommand({
    Bucket: MINIO_BUCKET,
    Key: objectKey,
  });

  await client.send(command);
  return true;
}
