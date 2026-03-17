import z from "zod";

// ---------------------------------------------------------------------------
// File path safety
// ---------------------------------------------------------------------------

const FILE_PATH_RE = /^[\w.\-/@]+$/;

/** ファイルパスが安全かどうか検証する（path traversal / absolute path 対策） */
export function isSafeFilePath(path: string): boolean {
  if (!path || path.startsWith("/") || path.includes("..") || path.includes("\0")) {
    return false;
  }
  return FILE_PATH_RE.test(path);
}

// ---------------------------------------------------------------------------
// Request schema
// ---------------------------------------------------------------------------

const MAX_FILE_BYTES = 500 * 1024; // 500 KB per file (text)
const MAX_BINARY_DATA_URL_BYTES = 2 * 1024 * 1024; // 2 MB per binary file (base64 data URL)
const MAX_TOTAL_BYTES = 10 * 1024 * 1024; // 10 MB total
const MAX_FILES = 200;

export const WorkspaceFileInputSchema = z.object({
  path: z
    .string()
    .min(1, "path は必須です")
    .max(512, "path は 512 文字以内にしてください"),
  content: z
    .string()
    .max(MAX_FILE_BYTES, `1ファイルは ${MAX_FILE_BYTES / 1024} KB 以内にしてください`),
  language: z
    .string()
    .min(1)
    .max(64),
  data_url: z
    .string()
    .max(MAX_BINARY_DATA_URL_BYTES, `バイナリファイルは ${MAX_BINARY_DATA_URL_BYTES / 1024 / 1024} MB 以内にしてください`)
    .optional(),
  mime_type: z
    .string()
    .max(128)
    .optional(),
  /** ストレージ参照: すでに MinIO にアップロード済みの objectKey */
  storage_object_key: z
    .string()
    .max(1024)
    .optional(),
});

export type WorkspaceFileInput = z.infer<typeof WorkspaceFileInputSchema>;

export const SaveWorkspaceRequestSchema = z.object({
  files: z
    .array(WorkspaceFileInputSchema)
    .min(1, "files は 1 件以上必要です")
    .max(MAX_FILES, `files は ${MAX_FILES} 件以内にしてください`),
});

export type SaveWorkspaceRequest = z.infer<typeof SaveWorkspaceRequestSchema>;

// ---------------------------------------------------------------------------
// Response type
// ---------------------------------------------------------------------------

export type SaveWorkspaceResponse = {
  artifact_id: string
  file_count: number
  bytes: number
  saved_at: string
};

// ---------------------------------------------------------------------------
// Manifest stored in MinIO
// ---------------------------------------------------------------------------

export type WorkspaceManifestEntry = {
  path: string
  object_key: string
  language: string
  bytes: number
  mime_type?: string
  /** true の場合、MinIO に生バイナリが保存されている（レガシー: data URL テキスト） */
  is_raw_binary?: boolean
  /** true の場合、object_key はアップロード済みストレージファイルへの参照 */
  is_storage_ref?: boolean
};

export type WorkspaceManifest = {
  version: 1
  artifact_id: string
  saved_at: string
  files: WorkspaceManifestEntry[]
};

export const WorkspaceManifestEntrySchema = z.object({
  path: z.string().min(1).max(512),
  object_key: z.string().min(1),
  language: z.string().min(1).max(64),
  bytes: z.number().int().nonnegative(),
  mime_type: z.string().max(128).optional(),
  is_raw_binary: z.boolean().optional(),
  is_storage_ref: z.boolean().optional(),
});

export const WorkspaceManifestSchema = z.object({
  version: z.literal(1),
  artifact_id: z.string().uuid(),
  saved_at: z.string(),
  files: z.array(WorkspaceManifestEntrySchema),
});

// ---------------------------------------------------------------------------
// Load response type
// ---------------------------------------------------------------------------

export type LoadWorkspaceFileResult = {
  path: string
  content: string
  language: string
  data_url?: string
  mime_type?: string
  /** ストレージ参照の場合、元の objectKey を返す（再保存時に再アップロード不要にするため） */
  storage_object_key?: string
};

export type LoadWorkspaceResponse = {
  artifact_id: string
  saved_at: string
  files: LoadWorkspaceFileResult[]
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export { MAX_TOTAL_BYTES };
