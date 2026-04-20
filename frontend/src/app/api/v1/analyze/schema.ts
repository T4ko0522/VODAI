import z from "zod";

// ---------------------------------------------------------------------------
// Request: POST /analyze
// ---------------------------------------------------------------------------

export const AnalyzeRequestSchema = z.object({
  project_id: z.string().uuid(),
  asset_id: z.string().uuid(),
});

export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

export type AnalyzeCreateResponse = {
  job_id: string
  status: string
};

export type AnalyzeStatusResponse = {
  job_id: string
  status: string
  type: string
  error: string | null
  error_code: string | null
  result_prefix: string | null
};
