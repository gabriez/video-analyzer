import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from "typeorm";
import { UserEntity } from "./UserEntity.js";

@Entity("telegram_link_tokens")
export class TelegramLinkTokenEntity {
  @PrimaryColumn({ type: "text", name: "token_hash" })
  tokenHash!: string;

  @Column({ type: "text", name: "user_id", nullable: false })
  userId!: string;

  @ManyToOne(
    () => UserEntity,
    (user) => user.telegramLinkTokens,
    { onDelete: "CASCADE" },
  )
  @JoinColumn({ name: "user_id" })
  user!: Relation<UserEntity>;

  @Column({ type: "text", name: "expires_at", nullable: false })
  expiresAt!: string;

  @Column({ type: "text", name: "used_at", nullable: true })
  usedAt!: string | null;

  @Column({ type: "text", name: "created_at", nullable: false, default: () => "(datetime('now'))" })
  createdAt!: string;
}
