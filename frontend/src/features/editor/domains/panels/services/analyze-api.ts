export type AnalyzeCreateRequest = {
  projectId: string
  fileKey: string
};

export type AnalyzeCreateResponse = {
  jobId: string
  status: string
};

export type AnalyzeStatusResponse = {
  jobId: string
  status: string
  type: string
  error: string | null
  errorCode: string | null
  resultPrefix: string | null
};

export type HighlightSource = "arousal" | "volume";

export type HighlightItem = {
  start_ms: number
  end_ms: number
  source: HighlightSource
  metric_max: number
  metric_mean: number
  z_score_max: number
  segment_count: number
};

export type HighlightsResult = {
  algorithm: string
  parameters: {
    threshold_z: number
    volume_threshold_z: number
    min_duration_ms: number
    merge_gap_ms: number
  }
  stats: {
    arousal_mean: number
    arousal_std: number
    rms_mean: number
    rms_std: number
    segment_count: number
  }
  highlights: HighlightItem[]
};

/**
 * 分析 API のエラー。
 *
 * `instanceof` は RSC 境界をまたぐと別 realm で再構築されて壊れることがあるため、
 * 判別は `isAnalyzeApiError` (リテラル `code` フィールドの比較) で行う。
 */
export class AnalyzeApiError extends Error {
  readonly code = "AnalyzeApiError" as const;
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "AnalyzeApiError";
    this.status = status;
  }
}

export function isAnalyzeApiError(value: unknown): value is AnalyzeApiError {
  return (
    typeof value === "object"
    && value !== null
    && (value as { code?: unknown }).code === "AnalyzeApiError"
  );
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new AnalyzeApiError(res.status, body || res.statusText);
  }
  return await res.json() as T;
}

export async function createAnalyzeJob(req: AnalyzeCreateRequest): Promise<AnalyzeCreateResponse> {
  const res = await fetch("/api/v1/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      project_id: req.projectId,
      file_key: req.fileKey,
    }),
  });
  const body = await parseJsonOrThrow<{ job_id: string, status: string }>(res);
  return { jobId: body.job_id, status: body.status };
}

export async function getAnalyzeStatus(jobId: string): Promise<AnalyzeStatusResponse> {
  const res = await fetch(`/api/v1/analyze/${encodeURIComponent(jobId)}`, {
    credentials: "include",
  });
  const body = await parseJsonOrThrow<{
    job_id: string
    status: string
    type: string
    error: string | null
    error_code: string | null
    result_prefix: string | null
  }>(res);
  return {
    jobId: body.job_id,
    status: body.status,
    type: body.type,
    error: body.error,
    errorCode: body.error_code,
    resultPrefix: body.result_prefix,
  };
}

export async function getAnalyzeHighlights(jobId: string): Promise<HighlightsResult> {
  const res = await fetch(
    `/api/v1/analyze/${encodeURIComponent(jobId)}/result/highlights`,
    { credentials: "include" },
  );
  return await parseJsonOrThrow<HighlightsResult>(res);
}

export type TranscriptSegment = {
  start_ms: number
  end_ms: number
  text: string
  speaker_id?: string
};

export type TranscriptResult = {
  language: string
  duration_ms: number
  model: string
  segments: TranscriptSegment[]
  words?: { start_ms: number, end_ms: number, word: string, speaker_id?: string }[]
};

export type ShotItem = {
  start_ms: number
  end_ms: number
};

export type ShotsResult = {
  detector: string
  threshold: number
  shots: ShotItem[]
  cut_points_ms: number[]
};

export async function getAnalyzeTranscript(jobId: string): Promise<TranscriptResult> {
  const res = await fetch(
    `/api/v1/analyze/${encodeURIComponent(jobId)}/result/transcript`,
    { credentials: "include" },
  );
  return await parseJsonOrThrow<TranscriptResult>(res);
}

export async function getAnalyzeShots(jobId: string): Promise<ShotsResult> {
  const res = await fetch(
    `/api/v1/analyze/${encodeURIComponent(jobId)}/result/shots`,
    { credentials: "include" },
  );
  return await parseJsonOrThrow<ShotsResult>(res);
}
