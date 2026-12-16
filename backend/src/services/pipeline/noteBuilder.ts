import type { GeminiExtraction } from "../ai/geminiService.js";

export interface NoteChunk {
  section_title: string;
  chunk_text: string;
}

export interface BuiltNote {
  markdown: string;
  chunks: NoteChunk[];
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

/**
 * Builds an Obsidian-compatible Markdown note with YAML frontmatter and
 * splits it into semantic section chunks for `note_chunks` indexing.
 */
export function buildObsidianNote(params: { extraction: GeminiExtraction; platform: string; sourceUrl: string; createdAt?: string }): BuiltNote {
  const { extraction, platform, sourceUrl } = params;
  const createdAt = params.createdAt ?? new Date().toISOString();

  const frontmatterLines = [
    "---",
    `title: ${yamlString(extraction.title)}`,
    `creator: ${yamlString(extraction.creator)}`,
    `platform: ${yamlString(platform)}`,
    `source_url: ${yamlString(sourceUrl)}`,
    `category: ${yamlString(extraction.category)}`,
    "tags:",
    ...extraction.tags.map((tag) => `  - ${yamlString(tag)}`),
    `created_at: ${yamlString(createdAt)}`,
    "---",
  ];

  const synopsisBody = extraction.focused_answer ? `${extraction.tldr}\n\n### Focus Answer\n${extraction.focused_answer}` : extraction.tldr;

  const takeawaysBody =
    extraction.key_takeaways.length > 0 ? extraction.key_takeaways.map((item) => `- ${item}`).join("\n") : "- No key takeaways extracted.";

  const onScreenBody = extraction.on_screen_text.length > 0 ? extraction.on_screen_text.map((item) => `- ${item}`).join("\n") : "- None.";

  const sections: NoteChunk[] = [
    { section_title: "Sinopsis", chunk_text: synopsisBody },
    { section_title: "Puntos Clave", chunk_text: takeawaysBody },
    { section_title: "Matiz Crítico", chunk_text: extraction.critical_nuance },
    { section_title: "Texto en Pantalla", chunk_text: onScreenBody },
  ];

  const markdownBody = sections.map((s) => `## ${s.section_title}\n\n${s.chunk_text}`).join("\n\n");
  const markdown = `${frontmatterLines.join("\n")}\n\n# ${extraction.title}\n\n${markdownBody}\n`;

  return { markdown, chunks: sections };
}
