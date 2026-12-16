import { Brackets, type DataSource, type Repository } from "typeorm";

import AppDataSource from "../appDataSource.js";
import { AnalyzedLinkEntity, type AnalyzedLinkStatus } from "../entities/AnalyzedLinkEntity.js";

export interface CreateAnalyzedLinkInput {
  id: string;
  userId: string;
  platform: string;
  canonicalUrl: string;
  userQuery?: string | null;
  status?: AnalyzedLinkStatus;
}

export interface ListAnalyzedLinksOptions {
  page?: number;
  limit?: number;
  cursor?: { createdAt: string; id: string } | null;
  platform?: string;
  category?: string;
  status?: AnalyzedLinkStatus;
  tag?: string;
  search?: string;
}

export interface ListAnalyzedLinksResult {
  items: AnalyzedLinkEntity[];
  total: number;
  hasMore: boolean;
  nextCursor: { createdAt: string; id: string } | null;
}

/**
 * TypeORM repository wrapper for `analyzed_links` with index-based cursor pagination.
 */
export class AnalyzedLinkRepository {
  private readonly repo: Repository<AnalyzedLinkEntity>;

  constructor(dataSource: DataSource = AppDataSource) {
    this.repo = dataSource.getRepository(AnalyzedLinkEntity);
  }

  async findByIdForUser(id: string, userId: string): Promise<AnalyzedLinkEntity | null> {
    return this.repo.findOne({ where: { id, userId } });
  }

  async findByUserAndCanonicalUrl(userId: string, canonicalUrl: string): Promise<AnalyzedLinkEntity | null> {
    return this.repo.findOne({ where: { userId, canonicalUrl } });
  }

  async createQueuedLink(input: CreateAnalyzedLinkInput): Promise<AnalyzedLinkEntity> {
    const entity = this.repo.create({
      id: input.id,
      userId: input.userId,
      platform: input.platform,
      canonicalUrl: input.canonicalUrl,
      userQuery: input.userQuery ?? null,
      status: input.status ?? "queued",
      tagsJson: "[]",
    });
    return this.repo.save(entity);
  }

  async listByUser(userId: string, options: ListAnalyzedLinksOptions = {}): Promise<ListAnalyzedLinksResult> {
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));
    const page = Math.max(1, options.page ?? 1);
    const cursor = options.cursor ?? null;

    const baseQb = this.repo.createQueryBuilder("link").where("link.userId = :userId", { userId });

    if (options.platform?.trim()) {
      baseQb.andWhere("link.platform = :platform", { platform: options.platform.trim() });
    }
    if (options.category?.trim()) {
      baseQb.andWhere("link.category = :category", { category: options.category.trim() });
    }
    if (options.status) {
      baseQb.andWhere("link.status = :status", { status: options.status });
    }
    if (options.tag?.trim()) {
      baseQb.andWhere("link.tagsJson LIKE :tagPattern", { tagPattern: `%${JSON.stringify(options.tag.trim())}%` });
    }
    if (options.search?.trim()) {
      const q = `%${options.search.trim()}%`;
      baseQb.andWhere(
        new Brackets((sub) => {
          sub.where("link.title LIKE :q", { q }).orWhere("link.summaryTldr LIKE :q", { q }).orWhere("link.canonicalUrl LIKE :q", { q });
        }),
      );
    }

    const total = await baseQb.getCount();

    const dataQb = baseQb.clone();
    if (cursor) {
      dataQb.andWhere(
        new Brackets((sub) => {
          sub.where("link.createdAt < :cursorCreatedAt", { cursorCreatedAt: cursor.createdAt }).orWhere(
            new Brackets((tie) => {
              tie.where("link.createdAt = :cursorCreatedAt", { cursorCreatedAt: cursor.createdAt }).andWhere("link.id < :cursorId", {
                cursorId: cursor.id,
              });
            }),
          );
        }),
      );
    } else if (page > 1) {
      dataQb.skip((page - 1) * limit);
    }

    const rows = await dataQb
      .orderBy("link.createdAt", "DESC")
      .addOrderBy("link.id", "DESC")
      .take(limit + 1)
      .getMany();

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items.at(-1);

    return {
      items,
      total,
      hasMore,
      nextCursor: hasMore && last ? { createdAt: last.createdAt, id: last.id } : null,
    };
  }

  async requeueFailed(id: string, userQuery: string | null): Promise<void> {
    if (userQuery !== null) {
      await this.repo.update({ id }, { status: "queued", errorMessage: null, userQuery, updatedAt: new Date().toISOString() });
    } else {
      await this.repo.update({ id }, { status: "queued", errorMessage: null, updatedAt: new Date().toISOString() });
    }
  }

  async requeueFailedForUser(id: string, userId: string): Promise<void> {
    await this.repo.update({ id, userId, status: "failed" }, { status: "queued", errorMessage: null, updatedAt: new Date().toISOString() });
  }

  async claimNextQueued(): Promise<AnalyzedLinkEntity | null> {
    return this.repo.manager.transaction(async (manager) => {
      const txRepo = manager.getRepository(AnalyzedLinkEntity);
      const next = await txRepo.findOne({
        where: { status: "queued" },
        order: { createdAt: "ASC" },
      });
      if (!next) {
        return null;
      }

      const result = await txRepo
        .createQueryBuilder()
        .update(AnalyzedLinkEntity)
        .set({ status: "processing", updatedAt: new Date().toISOString() })
        .where("id = :id AND status = 'queued'", { id: next.id })
        .execute();

      if (!result.affected) {
        return null;
      }

      return txRepo.findOne({ where: { id: next.id } });
    });
  }

  async updateMetadata(
    id: string,
    metadata: { creator?: string | null; title?: string | null; category?: string | null; tagsJson?: string; summaryTldr?: string | null },
  ): Promise<void> {
    await this.repo.update({ id }, { ...metadata, updatedAt: new Date().toISOString() });
  }

  async updateStatus(id: string, status: AnalyzedLinkStatus, errorMessage: string | null = null): Promise<void> {
    await this.repo.update({ id }, { status, errorMessage, updatedAt: new Date().toISOString() });
  }

  async markCompleted(
    id: string,
    data: {
      creator?: string | null;
      title?: string | null;
      category?: string | null;
      tagsJson?: string;
      summaryTldr?: string | null;
      githubPath?: string | null;
      githubCommitSha?: string | null;
      megaFileId?: string | null;
    },
  ): Promise<void> {
    await this.repo.update(
      { id },
      {
        ...data,
        status: "completed",
        errorMessage: null,
        updatedAt: new Date().toISOString(),
      },
    );
  }
}
