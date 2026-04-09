import { z } from "zod";

/**
 * Zod schemas for structured LLM outputs.
 *
 * - BacklogSchema: 20 ranked features generated in one shot
 * - ReviewVerdictSchema: reviewer agent's adversarial review of a diff
 *
 * Keep these stable — orchestrator code reads the parsed shapes directly.
 */

export const FeatureSpecSchema = z.object({
  title: z.string().min(3).max(120),
  slug: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9-]+$/, "must be lowercase kebab-case"),
  description: z.string().min(20).max(800),
  rationale: z.string().min(10).max(500),
  acceptance_criteria: z.array(z.string().min(5)).min(1).max(10),
  estimated_files_touched: z.number().int().min(1).max(30),
  impact_score: z.number().int().min(1).max(10),
  effort_score: z.number().int().min(1).max(10),
});

export type FeatureSpec = z.infer<typeof FeatureSpecSchema>;

export const BacklogSchema = z.object({
  features: z.array(FeatureSpecSchema).length(20),
});

export type Backlog = z.infer<typeof BacklogSchema>;

export const ReviewVerdictSchema = z.object({
  verdict: z.enum(["approve", "request_changes"]),
  summary: z.string().min(10).max(800),
  strengths: z.array(z.string()).min(0).max(10),
  concerns: z.array(z.string()).min(0).max(10),
  requested_changes: z.array(z.string()).min(0).max(10),
  risk_level: z.enum(["low", "med", "high"]),
});

export type ReviewVerdictOutput = z.infer<typeof ReviewVerdictSchema>;
