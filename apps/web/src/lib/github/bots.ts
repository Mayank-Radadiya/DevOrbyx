/**
 * GitHub App / bot authors always carry the `[bot]` login suffix; human
 * accounts cannot. Covers dependabot[bot], github-actions[bot], renovate[bot], etc.
 */
export function isBotAuthor(login: string | undefined | null): boolean {
  return !!login && /\[bot\]$/i.test(login);
}
