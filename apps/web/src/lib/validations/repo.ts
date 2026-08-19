import { z } from "zod";

/**
 * Zod validation schema for activating a repository into an organization.
 * Supports both snake_case and camelCase field variations for maximum client compatibility.
 */
export const activateRepoSchema = z
  .object({
    github_repo_id: z.union([z.number(), z.string()]).optional(),
    githubRepoId: z.union([z.number(), z.string()]).optional(),
    full_name: z.string().trim().min(1, "Repository full_name is required").max(255).optional(),
    fullName: z.string().trim().min(1, "Repository full_name is required").max(255).optional(),
    default_branch: z.string().trim().min(1).max(255).optional().default("main"),
    defaultBranch: z.string().trim().min(1).max(255).optional().default("main"),
    test_command: z.string().trim().optional().nullable(),
    testCommand: z.string().trim().optional().nullable(),
    lint_command: z.string().trim().optional().nullable(),
    lintCommand: z.string().trim().optional().nullable(),
  })
  .refine(
    (data) =>
      Boolean(
        (data.github_repo_id !== undefined && String(data.github_repo_id).trim().length > 0) ||
        (data.githubRepoId !== undefined && String(data.githubRepoId).trim().length > 0)
      ),
    {
      message: "github_repo_id is required",
      path: ["github_repo_id"],
    }
  )
  .refine((data) => Boolean(data.full_name || data.fullName), {
    message: "full_name is required",
    path: ["full_name"],
  });

export type ActivateRepoInput = z.infer<typeof activateRepoSchema>;

/**
 * Sanitized repository structure returned by the available repositories endpoint.
 */
export interface AvailableRepo {
  github_repo_id: number | string;
  full_name: string;
  default_branch: string;
}
