import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";

interface NavigationGroup {
  group: string;
  pages: string[];
}

interface MintConfig {
  name?: string;
  favicon?: string;
  colors?: { primary?: string; light?: string; dark?: string };
  logo?: { light?: string; dark?: string };
  navigation?: NavigationGroup[] | { groups?: NavigationGroup[]; pages?: NavigationGroup[] };
}

const DOCS_ROOT = resolve(import.meta.dir, "..");

function findMdxFiles(dir: string): string[] {
  const results: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== ".turbo" && entry.name !== "tests") {
        results.push(...findMdxFiles(fullPath));
      }
    } else if (entry.isFile() && (entry.name.endsWith(".mdx") || entry.name.endsWith(".md"))) {
      results.push(fullPath);
    }
  }

  return results;
}

function slugifyHeader(headerText: string): string {
  return headerText
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function extractHeaders(content: string): Set<string> {
  const headers = new Set<string>();
  const headerRegex = /^(?:#{1,6})\s+(.+)$/gm;
  let match: RegExpExecArray | null;

  while ((match = headerRegex.exec(content)) !== null) {
    const title = match[1].trim();
    headers.add(slugifyHeader(title));
  }

  return headers;
}

function resolveInternalTarget(
  rawHref: string,
  sourceFile: string
): { filePath: string | null; anchor: string | null } {
  const [pathPart, anchor] = rawHref.split("#");

  if (!pathPart) {
    // Pure anchor in the same file
    return { filePath: sourceFile, anchor: anchor || null };
  }

  // Remove trailing slashes
  const cleanPath = pathPart.replace(/\/$/, "");

  // Candidate file paths
  const candidates: string[] = [];

  if (cleanPath.startsWith("/")) {
    // Absolute relative to docs root
    const stripped = cleanPath.slice(1);
    candidates.push(
      join(DOCS_ROOT, stripped),
      join(DOCS_ROOT, `${stripped}.mdx`),
      join(DOCS_ROOT, `${stripped}.md`),
      join(DOCS_ROOT, stripped, "index.mdx"),
      join(DOCS_ROOT, stripped, "index.md")
    );
  } else {
    // Relative to source file
    const baseDir = dirname(sourceFile);
    candidates.push(
      resolve(baseDir, cleanPath),
      resolve(baseDir, `${cleanPath}.mdx`),
      resolve(baseDir, `${cleanPath}.md`),
      resolve(baseDir, cleanPath, "index.mdx"),
      resolve(baseDir, cleanPath, "index.md")
    );
  }

  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return { filePath: candidate, anchor: anchor || null };
    }
  }

  return { filePath: null, anchor: anchor || null };
}

export function validateDocs(docsRoot: string = DOCS_ROOT): {
  success: boolean;
  errors: string[];
  checkedLinks: number;
  totalPages: number;
} {
  const errors: string[] = [];
  let checkedLinks = 0;

  // 1. Verify mint.json and docs.json
  const configFiles = ["mint.json", "docs.json"];
  let navGroups: NavigationGroup[] = [];

  for (const cfgFile of configFiles) {
    const configPath = join(docsRoot, cfgFile);
    if (!existsSync(configPath)) {
      errors.push(`Configuration file missing: ${cfgFile}`);
      continue;
    }

    try {
      const parsed: MintConfig = JSON.parse(readFileSync(configPath, "utf-8"));
      if (!parsed.name) errors.push(`${cfgFile}: missing "name" property`);
      if (!parsed.colors?.primary) errors.push(`${cfgFile}: missing "colors.primary" property`);
      if (!parsed.favicon) errors.push(`${cfgFile}: missing "favicon" property`);

      let groups: NavigationGroup[] = [];
      if (Array.isArray(parsed.navigation)) {
        groups = parsed.navigation;
      } else if (parsed.navigation && typeof parsed.navigation === "object") {
        groups = (parsed.navigation as any).groups || (parsed.navigation as any).pages || [];
      }

      if (groups.length === 0) {
        errors.push(`${cfgFile}: navigation groups cannot be empty`);
      } else {
        navGroups = groups;
      }
    } catch (err) {
      errors.push(`Failed to parse ${cfgFile}: ${(err as Error).message}`);
    }
  }

  // 2. Verify all navigation pages exist on disk
  for (const group of navGroups) {
    for (const page of group.pages) {
      const candidates = [
        join(docsRoot, `${page}.mdx`),
        join(docsRoot, `${page}.md`),
        join(docsRoot, "docs", `${page}.mdx`),
        join(docsRoot, "docs", `${page}.md`),
        join(docsRoot, page, "index.mdx"),
      ];
      const exists = candidates.some((c) => existsSync(c));
      if (!exists) {
        errors.push(`Navigation page "${page}" in group "${group.group}" not found on disk.`);
      }
    }
  }

  // 3. Scan all MDX files for broken links
  const mdxFiles = findMdxFiles(docsRoot);
  const markdownLinkRegex = /\[([^\]]*)\]\(([^)]+)\)/g;
  const cardHrefRegex = /<(?:Card|a)\b[^>]*\bhref=["']([^"']+)["'][^>]*>/g;
  const imageSrcRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;

  for (const file of mdxFiles) {
    const content = readFileSync(file, "utf-8");
    const relativeSource = file.replace(`${docsRoot}/`, "");

    // Check markdown links: [text](href)
    let match: RegExpExecArray | null;
    while ((match = markdownLinkRegex.exec(content)) !== null) {
      const href = match[2].trim();
      checkedLinks++;

      // Skip external, mailto, tel
      if (/^(https?:\/\/|mailto:|tel:)/.test(href)) {
        continue;
      }

      // Skip images handled separately
      if (/\.(svg|png|jpg|jpeg|gif|webp)$/i.test(href)) {
        const imgTarget = resolveInternalTarget(href, file);
        if (!imgTarget.filePath) {
          errors.push(`Broken image reference in ${relativeSource}: "${href}"`);
        }
        continue;
      }

      const { filePath, anchor } = resolveInternalTarget(href, file);

      if (!filePath) {
        errors.push(`Broken internal link in ${relativeSource}: "${href}"`);
      } else if (anchor) {
        const targetContent = readFileSync(filePath, "utf-8");
        const targetHeaders = extractHeaders(targetContent);
        const sluggedAnchor = slugifyHeader(anchor);
        if (!targetHeaders.has(sluggedAnchor)) {
          errors.push(
            `Broken anchor link in ${relativeSource}: "${href}" (anchor #${sluggedAnchor} not found in ${filePath.replace(`${docsRoot}/`, "")})`
          );
        }
      }
    }

    // Check Card/a href: <Card href="..." />
    while ((match = cardHrefRegex.exec(content)) !== null) {
      const href = match[1].trim();
      checkedLinks++;

      if (/^(https?:\/\/|mailto:|tel:)/.test(href)) {
        continue;
      }

      const { filePath } = resolveInternalTarget(href, file);
      if (!filePath) {
        errors.push(`Broken Card href link in ${relativeSource}: "${href}"`);
      }
    }

    // Check images: ![alt](src)
    while ((match = imageSrcRegex.exec(content)) !== null) {
      const src = match[2].trim();
      checkedLinks++;

      if (/^(https?:\/\/)/.test(src)) {
        continue;
      }

      const { filePath } = resolveInternalTarget(src, file);
      if (!filePath) {
        errors.push(`Broken image src in ${relativeSource}: "${src}"`);
      }
    }
  }

  return {
    success: errors.length === 0,
    errors,
    checkedLinks,
    totalPages: mdxFiles.length,
  };
}

// CLI entrypoint if run directly
if (import.meta.main) {
  console.log("🔍 Scanning DevOrbit documentation for broken links...");
  const result = validateDocs(DOCS_ROOT);

  if (result.success) {
    console.log(
      `✅ Link validation passed! Verified ${result.checkedLinks} links across ${result.totalPages} documentation pages.`
    );
    process.exit(0);
  } else {
    console.error(`❌ Found ${result.errors.length} broken links or configuration issues:`);
    for (const err of result.errors) {
      console.error(`  • ${err}`);
    }
    process.exit(1);
  }
}
