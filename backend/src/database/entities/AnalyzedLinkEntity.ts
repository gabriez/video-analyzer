import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, type Relation, Unique } from "typeorm";
import { NoteChunkEntity } from "./NoteChunkEntity.js";
import { UserEntity } from "./UserEntity.js";

export type AnalyzedLinkStatus = "queued" | "processing" | "completed" | "failed";

@Entity("analyzed_links")
@Unique(["userId", "canonicalUrl"])
@Index("idx_analyzed_links_user_status", ["userId", "status"])
@Index("idx_analyzed_links_status_created", ["status", "createdAt"])
@Index("idx_analyzed_links_user_created_id", ["userId", "createdAt", "id"])
export class AnalyzedLinkEntity {
  @PrimaryColumn({ type: "text" })
  id!: string;

  @Column({ type: "text", name: "user_id", nullable: false })
  userId!: string;

  @ManyToOne(
    () => UserEntity,
    (user) => user.analyzedLinks,
    { onDelete: "CASCADE" },
  )
  @JoinColumn({ name: "user_id" })
  user!: Relation<UserEntity>;

  @Column({ type: "text", nullable: false })
  platform!: string;

  @Column({ type: "text", name: "canonical_url", nullable: false })
  canonicalUrl!: string;

  @Column({ type: "text", name: "user_query", nullable: true })
  userQuery!: string | null;

  @Column({ type: "text", nullable: true })
  creator!: string | null;

  @Column({ type: "text", nullable: true })
  title!: string | null;

  @Column({ type: "text", nullable: true })
  category!: string | null;

  @Column({ type: "text", name: "tags_json", nullable: false, default: "[]" })
  tagsJson!: string;

  @Column({ type: "text", name: "summary_tldr", nullable: true })
  summaryTldr!: string | null;

  @Column({ type: "text", name: "github_path", nullable: true })
  githubPath!: string | null;

  @Column({ type: "text", name: "github_commit_sha", nullable: true })
  githubCommitSha!: string | null;

  @Column({ type: "text", name: "mega_file_id", nullable: true })
  megaFileId!: string | null;

  @Column({ type: "text", nullable: false })
  status!: AnalyzedLinkStatus;

  @Column({ type: "text", name: "error_message", nullable: true })
  errorMessage!: string | null;

  @Column({ type: "text", name: "created_at", nullable: false, default: () => "(datetime('now'))" })
  createdAt!: string;

  @Column({ type: "text", name: "updated_at", nullable: false, default: () => "(datetime('now'))" })
  updatedAt!: string;

  @OneToMany(
    () => NoteChunkEntity,
    (chunk) => chunk.link,
  )
  chunks!: Relation<NoteChunkEntity[]>;
}
