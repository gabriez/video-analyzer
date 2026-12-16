import type { AnalyzedLinkDetail, AnalyzedLinkSummary } from "../types";

/**
 * Sanitizes a path segment or filename so it is safe across Linux, macOS, and Windows vaults.
 */
export function sanitizePathSegment(value: string | null | undefined, fallback: string): string {
  const cleaned = (value ?? "")
    .replace(/[\\/:*?"<>|#^[\]]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "");

  return cleaned.length > 0 ? cleaned.slice(0, 100).trim() : fallback;
}

/**
 * Parses `tags_json` from the backend into a normalized string array.
 */
export function parseTags(tagsJson: string | null | undefined): string[] {
  if (!tagsJson) return [];
  try {
    const parsed = JSON.parse(tagsJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t): t is string => typeof t === "string" && t.trim().length > 0).map((t) => t.trim());
  } catch {
    return [];
  }
}

/**
 * Builds the target Vault path: `<targetFolder>/<platform>/<category>/<title>.md`.
 */
export function buildNotePath(targetFolder: string, link: Pick<AnalyzedLinkSummary, "id" | "platform" | "category" | "title">): string {
  const root = targetFolder
    .split("/")
    .map((part) => sanitizePathSegment(part, ""))
    .filter(Boolean)
    .join("/");

  const platform = sanitizePathSegment(link.platform, "unknown");
  const category = sanitizePathSegment(link.category, "uncategorized");
  const baseName = sanitizePathSegment(link.title, link.id);

  const prefix = root ? `${root}/` : "";
  return `${prefix}${platform}/${category}/${baseName}.md`;
}

function escapeYamlString(value: string): string {
  return JSON.stringify(value);
}

/**
 * Formats an `AnalyzedLinkDetail` payload into an Obsidian Markdown note with YAML frontmatter.
 */
export function formatLinkAsMarkdown(detail: AnalyzedLinkDetail): string {
  const { link, markdown_preview: markdownPreview } = detail;
  const tags = parseTags(link.tags_json);
  const title = link.title?.trim() || link.id;

  const frontmatterLines = [
    "---",
    `video_analyzer_id: ${escapeYamlString(link.id)}`,
    `title: ${escapeYamlString(title)}`,
    `source_url: ${escapeYamlString(link.canonical_url)}`,
    `platform: ${escapeYamlString(link.platform || "unknown")}`,
    `category: ${escapeYamlString(link.category || "uncategorized")}`,
  ];

  if (link.creator) {
    frontmatterLines.push(`creator: ${escapeYamlString(link.creator)}`);
  }

  if (tags.length > 0) {
    frontmatterLines.push("tags:");
    for (const tag of tags) {
      frontmatterLines.push(`  - ${escapeYamlString(tag)}`);
    }
  }

  frontmatterLines.push(`created_at: ${escapeYamlString(link.created_at)}`);
  frontmatterLines.push(`updated_at: ${escapeYamlString(link.updated_at)}`);
  frontmatterLines.push("---");

  const bodyParts: string[] = [frontmatterLines.join("\n"), `# ${title}`];

  if (link.summary_tldr?.trim()) {
    bodyParts.push(`> [!summary] TL;DR\n> ${link.summary_tldr.trim().replace(/\n/g, "\n> ")}`);
  }

  bodyParts.push(`**Source:** ${link.canonical_url}`);

  if (markdownPreview.trim()) {
    bodyParts.push(markdownPreview.trim());
  }

  return `${bodyParts.join("\n\n")}\n`;
}
