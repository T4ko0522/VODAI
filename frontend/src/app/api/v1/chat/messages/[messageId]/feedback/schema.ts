import { z } from "zod";

export const ChatFeedbackDecisionSchema = z.enum([
  "accept",
  "reject",
  "implicit_reject",
]);

export type ChatFeedbackDecision = z.infer<typeof ChatFeedbackDecisionSchema>;

export const ChatFeedbackRequestSchema = z
  .object({
    decision: ChatFeedbackDecisionSchema,
    appliedPaths: z.array(z.string().min(1)).optional(),
    workspaceManifestKey: z.string().min(1).optional(),
  })
  .strict();

export type ChatFeedbackRequest = z.infer<typeof ChatFeedbackRequestSchema>;

export const ChatFeedbackResponseSchema = z.object({
  decision: ChatFeedbackDecisionSchema,
  code_artifact_id: z.string().optional(),
  updated_keys: z.array(z.string()),
});

export type ChatFeedbackResponse = z.infer<typeof ChatFeedbackResponseSchema>;
