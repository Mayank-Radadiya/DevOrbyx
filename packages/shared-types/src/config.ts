import { z } from "zod";

/**
 * Blast radius configuration schema.
 * Restricts the maximum number of files and lines modified in an autonomous run.
 */
export const blastRadiusConfigSchema = z
  .object({
    max_files: z.number().int().positive().default(10),
    max_lines: z.number().int().positive().default(500),
  })
  .strict();

export type BlastRadiusConfig = z.infer<typeof blastRadiusConfigSchema>;

/**
 * Testing & verification configuration schema.
 * Specifies custom test and lint commands executed in sandboxes or local verification.
 */
export const testingConfigSchema = z
  .object({
    test_command: z.string().optional(),
    lint_command: z.string().optional(),
  })
  .strict();

export type TestingConfig = z.infer<typeof testingConfigSchema>;

/**
 * Model provider and model name override configuration schema.
 */
export const modelConfigSchema = z
  .object({
    provider: z.string().min(1),
    name: z.string().min(1),
  })
  .strict();

export type ModelConfig = z.infer<typeof modelConfigSchema>;

/**
 * Base object schema for .devorbit.yml repository configuration.
 */
const baseDevorbitConfigSchema = z
  .object({
    no_go_zones: z.preprocess((val) => (val === null ? [] : val), z.array(z.string()).default([])),
    blast_radius: z.preprocess(
      (val) => (val === null ? {} : val),
      blastRadiusConfigSchema.default({
        max_files: 10,
        max_lines: 500,
      })
    ),
    testing: z.preprocess((val) => (val === null ? {} : val), testingConfigSchema.default({})),
    style_guide_paths: z.preprocess(
      (val) => (val === null ? [] : val),
      z.array(z.string()).default([])
    ),
    model: modelConfigSchema.optional(),
    auto_request_clarification: z.preprocess(
      (val) => (val === null || val === undefined ? false : val),
      z.boolean().default(false)
    ),
  })
  .strict();

/**
 * Strict Zod schema representing .devorbit.yml configuration file.
 * Handles empty / null inputs gracefully by supplying sensible defaults
 * while strictly rejecting unknown or malformed properties.
 */
export const devorbitConfigSchema = z.preprocess(
  (val) => (val === null || val === undefined ? {} : val),
  baseDevorbitConfigSchema
);

/**
 * Inferred TypeScript type for .devorbit.yml configuration.
 */
export type DevOrbitConfig = z.infer<typeof devorbitConfigSchema>;
