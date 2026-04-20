import z from "zod";

// ---------------------------------------------------------------------------
// Request: POST /analyze
// ---------------------------------------------------------------------------

export const AnalyzeRequestSchema = z.object({
  project_id: z.string().uuid(),
  file_key: z.string().min(1),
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
