import z from "zod";

// ---------------------------------------------------------------------------
// Request: POST /export/render
// ---------------------------------------------------------------------------

export const ExportRenderRequestSchema = z.object({
  project_id: z.string().uuid(),
  resolution: z.enum(["720p", "1080p", "4k"]),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
  codec: z.enum(["h264", "h265"]),
});

export type ExportRenderRequest = z.infer<typeof ExportRenderRequestSchema>;

// ---------------------------------------------------------------------------
// Resolution mapping
// ---------------------------------------------------------------------------

export const RESOLUTION_MAP = {
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
  "4k": { width: 3840, height: 2160 },
} as const;

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

export type ExportRenderResponse = {
  job_id: string
  status: string
};

export type ExportStatusResponse = {
  job_id: string
  status: string
  error?: string | null
  error_code?: string | null
  output_url?: string | null
};
