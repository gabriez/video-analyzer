import type { MigrationInterface, QueryRunner } from "typeorm";

import { VIRTUAL_TABLE_STATEMENTS } from "../sqlite.js";

export class VirtualTables1797397133575 implements MigrationInterface {
  name = "VirtualTables1797397133575";

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const statement of VIRTUAL_TABLE_STATEMENTS) {
      await queryRunner.query(statement);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS "note_chunks_au"`);
    await queryRunner.query(`DROP TRIGGER IF EXISTS "note_chunks_ad"`);
    await queryRunner.query(`DROP TRIGGER IF EXISTS "note_chunks_ai"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "note_chunks_fts"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "note_chunks_vec"`);
  }
}
