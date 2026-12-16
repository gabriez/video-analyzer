import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from "typeorm";
import { AnalyzedLinkEntity } from "./AnalyzedLinkEntity.js";
import { UserEntity } from "./UserEntity.js";

@Entity("note_chunks")
@Index("idx_note_chunks_link_id", ["linkId"])
@Index("idx_note_chunks_user_id", ["userId"])
export class NoteChunkEntity {
  @PrimaryGeneratedColumn({ type: "integer" })
  id!: number;

  @Column({ type: "text", name: "link_id", nullable: false })
  linkId!: string;

  @ManyToOne(
    () => AnalyzedLinkEntity,
    (link) => link.chunks,
    { onDelete: "CASCADE" },
  )
  @JoinColumn({ name: "link_id" })
  link!: Relation<AnalyzedLinkEntity>;

  @Column({ type: "text", name: "user_id", nullable: false })
  userId!: string;

  @ManyToOne(
    () => UserEntity,
    (user) => user.noteChunks,
    { onDelete: "CASCADE" },
  )
  @JoinColumn({ name: "user_id" })
  user!: Relation<UserEntity>;

  @Column({ type: "text", name: "section_title", nullable: false })
  sectionTitle!: string;

  @Column({ type: "text", name: "chunk_text", nullable: false })
  chunkText!: string;

  @Column({ type: "text", name: "created_at", nullable: false, default: () => "(datetime('now'))" })
  createdAt!: string;
}
