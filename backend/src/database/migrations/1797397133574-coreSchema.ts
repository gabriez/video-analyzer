import type { MigrationInterface, QueryRunner } from "typeorm";

export class CoreSchema1797397133574 implements MigrationInterface {
  name = "CoreSchema1797397133574";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "oauth_connections" (
                "id" text PRIMARY KEY NOT NULL,
                "user_id" text NOT NULL,
                "provider" text NOT NULL,
                "external_id" text,
                "encrypted_credentials" text,
                "metadata_json" text NOT NULL DEFAULT ('{}'),
                "created_at" text NOT NULL DEFAULT ((datetime('now'))),
                "updated_at" text NOT NULL DEFAULT ((datetime('now'))),
                CONSTRAINT "UQ_70c0e7daae0947c063a988dc073" UNIQUE ("provider", "external_id"),
                CONSTRAINT "UQ_6c79ee8c599e0f2436056cbb249" UNIQUE ("user_id", "provider")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "telegram_link_tokens" (
                "token_hash" text PRIMARY KEY NOT NULL,
                "user_id" text NOT NULL,
                "expires_at" text NOT NULL,
                "used_at" text,
                "created_at" text NOT NULL DEFAULT ((datetime('now')))
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "users" (
                "id" text PRIMARY KEY NOT NULL,
                "email" text NOT NULL,
                "password_hash" text NOT NULL,
                "created_at" text NOT NULL DEFAULT ((datetime('now'))),
                CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "note_chunks" (
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "link_id" text NOT NULL,
                "user_id" text NOT NULL,
                "section_title" text NOT NULL,
                "chunk_text" text NOT NULL,
                "created_at" text NOT NULL DEFAULT ((datetime('now')))
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_note_chunks_user_id" ON "note_chunks" ("user_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_note_chunks_link_id" ON "note_chunks" ("link_id")
        `);
    await queryRunner.query(`
            CREATE TABLE "analyzed_links" (
                "id" text PRIMARY KEY NOT NULL,
                "user_id" text NOT NULL,
                "platform" text NOT NULL,
                "canonical_url" text NOT NULL,
                "user_query" text,
                "creator" text,
                "title" text,
                "category" text,
                "tags_json" text NOT NULL DEFAULT ('[]'),
                "summary_tldr" text,
                "github_path" text,
                "github_commit_sha" text,
                "mega_file_id" text,
                "status" text NOT NULL,
                "error_message" text,
                "created_at" text NOT NULL DEFAULT ((datetime('now'))),
                "updated_at" text NOT NULL DEFAULT ((datetime('now'))),
                CONSTRAINT "UQ_d909473410c0b913ce968e36333" UNIQUE ("user_id", "canonical_url")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_analyzed_links_user_created_id" ON "analyzed_links" ("user_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_analyzed_links_status_created" ON "analyzed_links" ("status", "created_at")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_analyzed_links_user_status" ON "analyzed_links" ("user_id", "status")
        `);
    await queryRunner.query(`
            CREATE TABLE "resumes" (
                "create_at" datetime NOT NULL DEFAULT (datetime('now')),
                "deleted_at" datetime,
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "updated_at" datetime NOT NULL DEFAULT (datetime('now')),
                "telegram_id" text NOT NULL,
                "video_url" text NOT NULL,
                "original_prompt" text,
                "analysis_prompt" text,
                "storage_prompt" text,
                "status" varchar CHECK(
                    "status" IN (
                        'created',
                        'in_progress',
                        'processed',
                        'sent',
                        'failed'
                    )
                ) NOT NULL DEFAULT ('created'),
                "has_audio" boolean DEFAULT (0),
                "transcription" text,
                "content" text,
                "error_message" text,
                "delivery_attempts" integer NOT NULL DEFAULT (0),
                "next_delivery_retry_at" datetime,
                "delivered_at" datetime,
                "locked_at" datetime
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "temporary_oauth_connections" (
                "id" text PRIMARY KEY NOT NULL,
                "user_id" text NOT NULL,
                "provider" text NOT NULL,
                "external_id" text,
                "encrypted_credentials" text,
                "metadata_json" text NOT NULL DEFAULT ('{}'),
                "created_at" text NOT NULL DEFAULT ((datetime('now'))),
                "updated_at" text NOT NULL DEFAULT ((datetime('now'))),
                CONSTRAINT "UQ_70c0e7daae0947c063a988dc073" UNIQUE ("provider", "external_id"),
                CONSTRAINT "UQ_6c79ee8c599e0f2436056cbb249" UNIQUE ("user_id", "provider"),
                CONSTRAINT "FK_3f913611cd8bd88464c5f5ce632" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
            )
        `);
    await queryRunner.query(`
            INSERT INTO "temporary_oauth_connections"(
                    "id",
                    "user_id",
                    "provider",
                    "external_id",
                    "encrypted_credentials",
                    "metadata_json",
                    "created_at",
                    "updated_at"
                )
            SELECT "id",
                "user_id",
                "provider",
                "external_id",
                "encrypted_credentials",
                "metadata_json",
                "created_at",
                "updated_at"
            FROM "oauth_connections"
        `);
    await queryRunner.query(`
            DROP TABLE "oauth_connections"
        `);
    await queryRunner.query(`
            ALTER TABLE "temporary_oauth_connections"
                RENAME TO "oauth_connections"
        `);
    await queryRunner.query(`
            CREATE TABLE "temporary_telegram_link_tokens" (
                "token_hash" text PRIMARY KEY NOT NULL,
                "user_id" text NOT NULL,
                "expires_at" text NOT NULL,
                "used_at" text,
                "created_at" text NOT NULL DEFAULT ((datetime('now'))),
                CONSTRAINT "FK_48e2180101b8f6013a724f6ac1f" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
            )
        `);
    await queryRunner.query(`
            INSERT INTO "temporary_telegram_link_tokens"(
                    "token_hash",
                    "user_id",
                    "expires_at",
                    "used_at",
                    "created_at"
                )
            SELECT "token_hash",
                "user_id",
                "expires_at",
                "used_at",
                "created_at"
            FROM "telegram_link_tokens"
        `);
    await queryRunner.query(`
            DROP TABLE "telegram_link_tokens"
        `);
    await queryRunner.query(`
            ALTER TABLE "temporary_telegram_link_tokens"
                RENAME TO "telegram_link_tokens"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_note_chunks_user_id"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_note_chunks_link_id"
        `);
    await queryRunner.query(`
            CREATE TABLE "temporary_note_chunks" (
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "link_id" text NOT NULL,
                "user_id" text NOT NULL,
                "section_title" text NOT NULL,
                "chunk_text" text NOT NULL,
                "created_at" text NOT NULL DEFAULT ((datetime('now'))),
                CONSTRAINT "FK_88efca633f957ad299f0334e550" FOREIGN KEY ("link_id") REFERENCES "analyzed_links" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
                CONSTRAINT "FK_a8e250aedcf7876172ae30550e2" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
            )
        `);
    await queryRunner.query(`
            INSERT INTO "temporary_note_chunks"(
                    "id",
                    "link_id",
                    "user_id",
                    "section_title",
                    "chunk_text",
                    "created_at"
                )
            SELECT "id",
                "link_id",
                "user_id",
                "section_title",
                "chunk_text",
                "created_at"
            FROM "note_chunks"
        `);
    await queryRunner.query(`
            DROP TABLE "note_chunks"
        `);
    await queryRunner.query(`
            ALTER TABLE "temporary_note_chunks"
                RENAME TO "note_chunks"
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_note_chunks_user_id" ON "note_chunks" ("user_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_note_chunks_link_id" ON "note_chunks" ("link_id")
        `);
    await queryRunner.query(`
            DROP INDEX "idx_analyzed_links_user_created_id"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_analyzed_links_status_created"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_analyzed_links_user_status"
        `);
    await queryRunner.query(`
            CREATE TABLE "temporary_analyzed_links" (
                "id" text PRIMARY KEY NOT NULL,
                "user_id" text NOT NULL,
                "platform" text NOT NULL,
                "canonical_url" text NOT NULL,
                "user_query" text,
                "creator" text,
                "title" text,
                "category" text,
                "tags_json" text NOT NULL DEFAULT ('[]'),
                "summary_tldr" text,
                "github_path" text,
                "github_commit_sha" text,
                "mega_file_id" text,
                "status" text NOT NULL,
                "error_message" text,
                "created_at" text NOT NULL DEFAULT ((datetime('now'))),
                "updated_at" text NOT NULL DEFAULT ((datetime('now'))),
                CONSTRAINT "UQ_d909473410c0b913ce968e36333" UNIQUE ("user_id", "canonical_url"),
                CONSTRAINT "FK_5f4a760302f5574c782928ff20e" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
            )
        `);
    await queryRunner.query(`
            INSERT INTO "temporary_analyzed_links"(
                    "id",
                    "user_id",
                    "platform",
                    "canonical_url",
                    "user_query",
                    "creator",
                    "title",
                    "category",
                    "tags_json",
                    "summary_tldr",
                    "github_path",
                    "github_commit_sha",
                    "mega_file_id",
                    "status",
                    "error_message",
                    "created_at",
                    "updated_at"
                )
            SELECT "id",
                "user_id",
                "platform",
                "canonical_url",
                "user_query",
                "creator",
                "title",
                "category",
                "tags_json",
                "summary_tldr",
                "github_path",
                "github_commit_sha",
                "mega_file_id",
                "status",
                "error_message",
                "created_at",
                "updated_at"
            FROM "analyzed_links"
        `);
    await queryRunner.query(`
            DROP TABLE "analyzed_links"
        `);
    await queryRunner.query(`
            ALTER TABLE "temporary_analyzed_links"
                RENAME TO "analyzed_links"
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_analyzed_links_user_created_id" ON "analyzed_links" ("user_id", "created_at", "id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_analyzed_links_status_created" ON "analyzed_links" ("status", "created_at")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_analyzed_links_user_status" ON "analyzed_links" ("user_id", "status")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "idx_analyzed_links_user_status"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_analyzed_links_status_created"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_analyzed_links_user_created_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "analyzed_links"
                RENAME TO "temporary_analyzed_links"
        `);
    await queryRunner.query(`
            CREATE TABLE "analyzed_links" (
                "id" text PRIMARY KEY NOT NULL,
                "user_id" text NOT NULL,
                "platform" text NOT NULL,
                "canonical_url" text NOT NULL,
                "user_query" text,
                "creator" text,
                "title" text,
                "category" text,
                "tags_json" text NOT NULL DEFAULT ('[]'),
                "summary_tldr" text,
                "github_path" text,
                "github_commit_sha" text,
                "mega_file_id" text,
                "status" text NOT NULL,
                "error_message" text,
                "created_at" text NOT NULL DEFAULT ((datetime('now'))),
                "updated_at" text NOT NULL DEFAULT ((datetime('now'))),
                CONSTRAINT "UQ_d909473410c0b913ce968e36333" UNIQUE ("user_id", "canonical_url")
            )
        `);
    await queryRunner.query(`
            INSERT INTO "analyzed_links"(
                    "id",
                    "user_id",
                    "platform",
                    "canonical_url",
                    "user_query",
                    "creator",
                    "title",
                    "category",
                    "tags_json",
                    "summary_tldr",
                    "github_path",
                    "github_commit_sha",
                    "mega_file_id",
                    "status",
                    "error_message",
                    "created_at",
                    "updated_at"
                )
            SELECT "id",
                "user_id",
                "platform",
                "canonical_url",
                "user_query",
                "creator",
                "title",
                "category",
                "tags_json",
                "summary_tldr",
                "github_path",
                "github_commit_sha",
                "mega_file_id",
                "status",
                "error_message",
                "created_at",
                "updated_at"
            FROM "temporary_analyzed_links"
        `);
    await queryRunner.query(`
            DROP TABLE "temporary_analyzed_links"
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_analyzed_links_user_status" ON "analyzed_links" ("user_id", "status")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_analyzed_links_status_created" ON "analyzed_links" ("status", "created_at")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_analyzed_links_user_created_id" ON "analyzed_links" ("user_id", "created_at", "id")
        `);
    await queryRunner.query(`
            DROP INDEX "idx_note_chunks_link_id"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_note_chunks_user_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "note_chunks"
                RENAME TO "temporary_note_chunks"
        `);
    await queryRunner.query(`
            CREATE TABLE "note_chunks" (
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "link_id" text NOT NULL,
                "user_id" text NOT NULL,
                "section_title" text NOT NULL,
                "chunk_text" text NOT NULL,
                "created_at" text NOT NULL DEFAULT ((datetime('now')))
            )
        `);
    await queryRunner.query(`
            INSERT INTO "note_chunks"(
                    "id",
                    "link_id",
                    "user_id",
                    "section_title",
                    "chunk_text",
                    "created_at"
                )
            SELECT "id",
                "link_id",
                "user_id",
                "section_title",
                "chunk_text",
                "created_at"
            FROM "temporary_note_chunks"
        `);
    await queryRunner.query(`
            DROP TABLE "temporary_note_chunks"
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_note_chunks_link_id" ON "note_chunks" ("link_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_note_chunks_user_id" ON "note_chunks" ("user_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "telegram_link_tokens"
                RENAME TO "temporary_telegram_link_tokens"
        `);
    await queryRunner.query(`
            CREATE TABLE "telegram_link_tokens" (
                "token_hash" text PRIMARY KEY NOT NULL,
                "user_id" text NOT NULL,
                "expires_at" text NOT NULL,
                "used_at" text,
                "created_at" text NOT NULL DEFAULT ((datetime('now')))
            )
        `);
    await queryRunner.query(`
            INSERT INTO "telegram_link_tokens"(
                    "token_hash",
                    "user_id",
                    "expires_at",
                    "used_at",
                    "created_at"
                )
            SELECT "token_hash",
                "user_id",
                "expires_at",
                "used_at",
                "created_at"
            FROM "temporary_telegram_link_tokens"
        `);
    await queryRunner.query(`
            DROP TABLE "temporary_telegram_link_tokens"
        `);
    await queryRunner.query(`
            ALTER TABLE "oauth_connections"
                RENAME TO "temporary_oauth_connections"
        `);
    await queryRunner.query(`
            CREATE TABLE "oauth_connections" (
                "id" text PRIMARY KEY NOT NULL,
                "user_id" text NOT NULL,
                "provider" text NOT NULL,
                "external_id" text,
                "encrypted_credentials" text,
                "metadata_json" text NOT NULL DEFAULT ('{}'),
                "created_at" text NOT NULL DEFAULT ((datetime('now'))),
                "updated_at" text NOT NULL DEFAULT ((datetime('now'))),
                CONSTRAINT "UQ_70c0e7daae0947c063a988dc073" UNIQUE ("provider", "external_id"),
                CONSTRAINT "UQ_6c79ee8c599e0f2436056cbb249" UNIQUE ("user_id", "provider")
            )
        `);
    await queryRunner.query(`
            INSERT INTO "oauth_connections"(
                    "id",
                    "user_id",
                    "provider",
                    "external_id",
                    "encrypted_credentials",
                    "metadata_json",
                    "created_at",
                    "updated_at"
                )
            SELECT "id",
                "user_id",
                "provider",
                "external_id",
                "encrypted_credentials",
                "metadata_json",
                "created_at",
                "updated_at"
            FROM "temporary_oauth_connections"
        `);
    await queryRunner.query(`
            DROP TABLE "temporary_oauth_connections"
        `);
    await queryRunner.query(`
            DROP TABLE "resumes"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_analyzed_links_user_status"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_analyzed_links_status_created"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_analyzed_links_user_created_id"
        `);
    await queryRunner.query(`
            DROP TABLE "analyzed_links"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_note_chunks_link_id"
        `);
    await queryRunner.query(`
            DROP INDEX "idx_note_chunks_user_id"
        `);
    await queryRunner.query(`
            DROP TABLE "note_chunks"
        `);
    await queryRunner.query(`
            DROP TABLE "users"
        `);
    await queryRunner.query(`
            DROP TABLE "telegram_link_tokens"
        `);
    await queryRunner.query(`
            DROP TABLE "oauth_connections"
        `);
  }
}
