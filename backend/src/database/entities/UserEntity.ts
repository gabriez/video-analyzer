import { Column, Entity, OneToMany, PrimaryColumn, type Relation } from "typeorm";
import { AnalyzedLinkEntity } from "./AnalyzedLinkEntity.js";
import { NoteChunkEntity } from "./NoteChunkEntity.js";
import { OAuthConnectionEntity } from "./OAuthConnectionEntity.js";
import { TelegramLinkTokenEntity } from "./TelegramLinkTokenEntity.js";

@Entity("users")
export class UserEntity {
  @PrimaryColumn({ type: "text" })
  id!: string;

  @Column({ type: "text", unique: true, nullable: false })
  email!: string;

  @Column({ type: "text", name: "password_hash", nullable: false })
  passwordHash!: string;

  @Column({ type: "text", name: "created_at", nullable: false, default: () => "(datetime('now'))" })
  createdAt!: string;

  @OneToMany(
    () => OAuthConnectionEntity,
    (connection) => connection.user,
  )
  oauthConnections!: Relation<OAuthConnectionEntity[]>;

  @OneToMany(
    () => TelegramLinkTokenEntity,
    (token) => token.user,
  )
  telegramLinkTokens!: Relation<TelegramLinkTokenEntity[]>;

  @OneToMany(
    () => AnalyzedLinkEntity,
    (link) => link.user,
  )
  analyzedLinks!: Relation<AnalyzedLinkEntity[]>;

  @OneToMany(
    () => NoteChunkEntity,
    (chunk) => chunk.user,
  )
  noteChunks!: Relation<NoteChunkEntity[]>;
}
