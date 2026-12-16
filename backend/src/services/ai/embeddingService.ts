import type { NoteChunk } from "../pipeline/noteBuilder.js";

export const EMBEDDING_DIMENSIONS = 768;
const DEFAULT_EMBEDDING_MODEL = "google/gemini-embedding-001";

export interface OpenRouterEmbeddingClientLike {
  embeddings: {
    create(params: { model: string; input: string; dimensions?: number }): Promise<{
      data: Array<{ embedding: number[] }>;
    }>;
  };
}

export interface EmbeddedChunk extends NoteChunk {
  embedding: Float32Array;
}

/**
 * Converts a numeric embedding vector into a 768-dimension `Float32Array` for `sqlite-vec`.
 */
export function toFloat32Vector(values: number[]): Float32Array {
  if (values.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Expected ${EMBEDDING_DIMENSIONS}-dimensional embedding, received ${values.length}`);
  }
  return new Float32Array(values);
}

/**
 * Generates a 768-dimensional embedding vector via OpenRouter (`openai` SDK).
 */
export async function embedText(text: string, client: OpenRouterEmbeddingClientLike, model = DEFAULT_EMBEDDING_MODEL): Promise<Float32Array> {
  const response = await client.embeddings.create({
    model,
    input: text,
    dimensions: EMBEDDING_DIMENSIONS,
  });

  const values = response.data[0]?.embedding;
  if (!values) {
    throw new Error("OpenRouter embeddings.create returned empty embedding values");
  }

  return toFloat32Vector(values);
}

/**
 * Generates 768-dimensional embeddings for all note chunks.
 */
export async function embedChunks(
  chunks: NoteChunk[],
  client: OpenRouterEmbeddingClientLike,
  model = DEFAULT_EMBEDDING_MODEL,
): Promise<EmbeddedChunk[]> {
  const embedded: EmbeddedChunk[] = [];
  for (const chunk of chunks) {
    const embedding = await embedText(`${chunk.section_title}\n${chunk.chunk_text}`, client, model);
    embedded.push({ ...chunk, embedding });
  }
  return embedded;
}
