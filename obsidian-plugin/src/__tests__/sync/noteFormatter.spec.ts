import { describe, expect, it } from "vitest";

import { buildNotePath, formatLinkAsMarkdown, parseTags, sanitizePathSegment } from "../../sync/noteFormatter";
import type { AnalyzedLinkDetail } from "../../types";

describe("noteFormatter", () => {
  it("sanitizes unsafe path characters and falls back when empty", () => {
    expect(sanitizePathSegment('My: Video / "Test"?', "fallback")).toBe("My- Video - -Test-");
    expect(sanitizePathSegment("   ...   ", "fallback")).toBe("fallback");
  });

  it("organizes notes as <targetFolder>/<platform>/<category>/<title>.md", () => {
    const path = buildNotePath("Video Analyzer", {
      id: "link-123",
      platform: "youtube",
      category: "AI & Agents",
      title: "Building Plugins: Part 1",
    });

    expect(path).toBe("Video Analyzer/youtube/AI & Agents/Building Plugins- Part 1.md");
  });

  it("uses fallback segments when platform, category, or title are missing", () => {
    const path = buildNotePath("", {
      id: "link-456",
      platform: "",
      category: null,
      title: null,
    });

    expect(path).toBe("unknown/uncategorized/link-456.md");
  });

  it("parses tags_json safely", () => {
    expect(parseTags('["obsidian", "ai", " "]')).toEqual(["obsidian", "ai"]);
    expect(parseTags("not-json")).toEqual([]);
    expect(parseTags(null)).toEqual([]);
  });

  it("formats AnalyzedLinkDetail with YAML frontmatter, TL;DR, and markdown_preview", () => {
    const detail: AnalyzedLinkDetail = {
      link: {
        id: "abc-1",
        platform: "tiktok",
        canonical_url: "https://tiktok.com/@dev/video/1",
        creator: "@dev",
        title: "Quick Tip",
        category: "Productivity",
        tags_json: '["notes","obsidian"]',
        summary_tldr: "Use requestUrl to avoid CORS.",
        status: "completed",
        error_message: null,
        created_at: "2026-12-15T10:00:00Z",
        updated_at: "2026-12-15T10:05:00Z",
      },
      chunks: [{ id: 1, section_title: "Key Takeaway", chunk_text: "Always use requestUrl." }],
      markdown_preview: "## Key Takeaway\n\nAlways use requestUrl.",
    };

    const md = formatLinkAsMarkdown(detail);
    expect(md).toContain('video_analyzer_id: "abc-1"');
    expect(md).toContain('platform: "tiktok"');
    expect(md).toContain('category: "Productivity"');
    expect(md).toContain('  - "notes"');
    expect(md).toContain("> [!summary] TL;DR\n> Use requestUrl to avoid CORS.");
    expect(md).toContain("## Key Takeaway\n\nAlways use requestUrl.");
  });
});
