import { previewClock } from "./preview-url";

export const workspaceSlug = "preview-workspace";
export const workspaceName = "Orchard Lab";
export const longWorkspaceName = "SyntheticWorkspaceWithUnbrokenName".repeat(7);
export const longRepo = "synthetic-repository-with-unbroken-identifier".replaceAll("-", "").repeat(5);
export const longPath = `src/generated/${"SyntheticFileWithAnUnbrokenPathSegment".repeat(5)}.ts`;
export const largeSpend = 1_234_567.89;

export const updatedOn = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium", timeZone: "UTC",
}).format(new Date(previewClock));
