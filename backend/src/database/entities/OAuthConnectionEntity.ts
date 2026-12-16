import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation, Unique } from "typeorm";
import { UserEntity } from "./UserEntity.js";

export type OAuthProvider = "github" | "mega" | "telegram";

@Entity("oauth_connections")
@Unique(["userId", "provider"])
@Unique(["provider", "externalId"])
export class OAuthConnectionEntity {
  @PrimaryColumn({ type: "text" })
  id!: string;

  @Column({ type: "text", name: "user_id", nullable: false })
  userId!: string;

  @ManyToOne(
    () => UserEntity,
    (user) => user.oauthConnections,
    { onDelete: "CASCADE" },
  )
  @JoinColumn({ name: "user_id" })
  user!: Relation<UserEntity>;

  @Column({ type: "text", nullable: false })
  provider!: OAuthProvider;

  @Column({ type: "text", name: "external_id", nullable: true })
  externalId!: string | null;

  @Column({ type: "text", name: "encrypted_credentials", nullable: true })
  encryptedCredentials!: string | null;

  @Column({ type: "text", name: "metadata_json", nullable: false, default: "{}" })
  metadataJson!: string;

  @Column({ type: "text", name: "created_at", nullable: false, default: () => "(datetime('now'))" })
  createdAt!: string;

  @Column({ type: "text", name: "updated_at", nullable: false, default: () => "(datetime('now'))" })
  updatedAt!: string;
}
