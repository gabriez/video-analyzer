import crypto from "node:crypto";
import type { DataSource, Repository } from "typeorm";

import AppDataSource from "../appDataSource.js";
import { OAuthConnectionEntity } from "../entities/OAuthConnectionEntity.js";
import { TelegramLinkTokenEntity } from "../entities/TelegramLinkTokenEntity.js";

export interface CreateTelegramLinkTokenInput {
  tokenHash: string;
  userId: string;
  expiresAt: string;
}

/**
 * TypeORM repository wrapper for `telegram_link_tokens`.
 */
export class TelegramLinkTokenRepository {
  private readonly repo: Repository<TelegramLinkTokenEntity>;
  private readonly dataSource: DataSource;

  constructor(dataSource: DataSource = AppDataSource) {
    this.repo = dataSource.getRepository(TelegramLinkTokenEntity);
    this.dataSource = dataSource;
  }

  async createToken(input: CreateTelegramLinkTokenInput): Promise<TelegramLinkTokenEntity> {
    const entity = this.repo.create({
      tokenHash: input.tokenHash,
      userId: input.userId,
      expiresAt: input.expiresAt,
      usedAt: null,
    });
    return this.repo.save(entity);
  }

  async findByTokenHash(tokenHash: string): Promise<TelegramLinkTokenEntity | null> {
    return this.repo.findOne({ where: { tokenHash } });
  }

  async markUsed(tokenHash: string, usedAt = new Date().toISOString()): Promise<void> {
    await this.repo.update({ tokenHash }, { usedAt });
  }

  async consumeTokenAndLinkTelegram(
    tokenHash: string,
    telegramChatId: string,
  ): Promise<{ ok: true; userId: string } | { ok: false; reason: "invalid_or_expired" }> {
    return this.dataSource.transaction(async (manager) => {
      const tokenRepo = manager.getRepository(TelegramLinkTokenEntity);
      const tokenRow = await tokenRepo.findOne({ where: { tokenHash } });

      const nowIso = new Date().toISOString().replace("T", " ").slice(0, 19);
      if (!tokenRow || tokenRow.usedAt !== null || tokenRow.expiresAt <= nowIso) {
        return { ok: false, reason: "invalid_or_expired" };
      }

      const updateResult = await tokenRepo
        .createQueryBuilder()
        .update(TelegramLinkTokenEntity)
        .set({ usedAt: nowIso })
        .where("token_hash = :tokenHash AND used_at IS NULL", { tokenHash })
        .execute();

      if (!updateResult.affected) {
        return { ok: false, reason: "invalid_or_expired" };
      }

      const oauthRepo = manager.getRepository(OAuthConnectionEntity);
      const existing = await oauthRepo.findOne({ where: { userId: tokenRow.userId, provider: "telegram" } });
      if (existing) {
        existing.externalId = String(telegramChatId);
        existing.updatedAt = new Date().toISOString();
        await oauthRepo.save(existing);
      } else {
        await oauthRepo.save(
          oauthRepo.create({
            id: crypto.randomUUID(),
            userId: tokenRow.userId,
            provider: "telegram",
            externalId: String(telegramChatId),
            encryptedCredentials: null,
            metadataJson: "{}",
          }),
        );
      }

      return { ok: true, userId: tokenRow.userId };
    });
  }
}
