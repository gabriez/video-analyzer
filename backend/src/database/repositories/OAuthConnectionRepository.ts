import type { DataSource, Repository } from "typeorm";

import AppDataSource from "../appDataSource.js";
import { OAuthConnectionEntity, type OAuthProvider } from "../entities/OAuthConnectionEntity.js";

export interface UpsertOAuthConnectionInput {
  id: string;
  userId: string;
  provider: OAuthProvider;
  externalId?: string | null;
  encryptedCredentials?: string | null;
  metadataJson?: string;
}

/**
 * TypeORM repository wrapper for `oauth_connections`.
 */
export class OAuthConnectionRepository {
  private readonly repo: Repository<OAuthConnectionEntity>;

  constructor(dataSource: DataSource = AppDataSource) {
    this.repo = dataSource.getRepository(OAuthConnectionEntity);
  }

  async findByUserAndProvider(userId: string, provider: OAuthProvider): Promise<OAuthConnectionEntity | null> {
    return this.repo.findOne({ where: { userId, provider } });
  }

  async findByProviderAndExternalId(provider: OAuthProvider, externalId: string): Promise<OAuthConnectionEntity | null> {
    return this.repo.findOne({ where: { provider, externalId } });
  }

  async listByUser(userId: string): Promise<OAuthConnectionEntity[]> {
    return this.repo.find({ where: { userId }, order: { createdAt: "ASC" } });
  }

  async upsertConnection(input: UpsertOAuthConnectionInput): Promise<OAuthConnectionEntity> {
    const existing = await this.findByUserAndProvider(input.userId, input.provider);
    if (existing) {
      existing.externalId = input.externalId ?? existing.externalId;
      existing.encryptedCredentials = input.encryptedCredentials ?? existing.encryptedCredentials;
      existing.metadataJson = input.metadataJson ?? existing.metadataJson;
      existing.updatedAt = new Date().toISOString();
      return this.repo.save(existing);
    }

    const entity = this.repo.create({
      id: input.id,
      userId: input.userId,
      provider: input.provider,
      externalId: input.externalId ?? null,
      encryptedCredentials: input.encryptedCredentials ?? null,
      metadataJson: input.metadataJson ?? "{}",
    });
    return this.repo.save(entity);
  }

  async deleteByUserAndProvider(userId: string, provider: OAuthProvider): Promise<number> {
    const result = await this.repo.delete({ userId, provider });
    return result.affected ?? 0;
  }
}
