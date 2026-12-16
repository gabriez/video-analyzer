import type { DataSource, Repository } from "typeorm";

import AppDataSource from "../appDataSource.js";
import { NoteChunkEntity } from "../entities/NoteChunkEntity.js";

export interface NoteChunkInput {
  sectionTitle: string;
  chunkText: string;
}

/**
 * TypeORM repository wrapper for `note_chunks`.
 */
export class NoteChunkRepository {
  private readonly repo: Repository<NoteChunkEntity>;
  private readonly dataSource: DataSource;

  constructor(dataSource: DataSource = AppDataSource) {
    this.repo = dataSource.getRepository(NoteChunkEntity);
    this.dataSource = dataSource;
  }

  async findByLinkIdForUser(linkId: string, userId: string): Promise<NoteChunkEntity[]> {
    return this.repo.find({
      where: { linkId, userId },
      order: { id: "ASC" },
    });
  }

  async replaceForLink(linkId: string, userId: string, chunks: NoteChunkInput[]): Promise<NoteChunkEntity[]> {
    return this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(NoteChunkEntity);
      await txRepo.delete({ linkId, userId });

      if (chunks.length === 0) {
        return [];
      }

      const entities = chunks.map((chunk) =>
        txRepo.create({
          linkId,
          userId,
          sectionTitle: chunk.sectionTitle,
          chunkText: chunk.chunkText,
        }),
      );
      return txRepo.save(entities);
    });
  }
}
