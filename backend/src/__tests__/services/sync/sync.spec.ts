import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { pushNoteToGitHub, sanitizePathSegment } from "../../../services/sync/githubSync.js";
import { type MegaFileNodeLike, MegaSessionExpiredError, pushNoteToMega } from "../../../services/sync/megaSync.js";
import { encryptSecret } from "../../../utils/crypto.js";

describe("Immutable External Sync (GitHub & Mega)", () => {
  const encryptionKey = crypto.randomBytes(32).toString("hex");

  describe("GitHub Sync Service", () => {
    it("should sanitize social_media, category, and slug against path traversal", () => {
      expect(sanitizePathSegment("../../../../etc/passwd")).toBe("etc-passwd");
      expect(sanitizePathSegment("YouTube / Shorts!")).toBe("youtube-shorts");
      expect(sanitizePathSegment("Educación & Tecnología")).toBe("educacion-tecnologia");
      expect(sanitizePathSegment("../../../..///")).toBe("note");
    });

    it("should push note with create-only semantics and append suffix on 422 collision", async () => {
      const encryptedToken = encryptSecret("gho_test_token_123", encryptionKey);
      const putFileMock = vi
        .fn()
        .mockResolvedValueOnce({ status: 422, errorMessage: "sha wasn't supplied" })
        .mockResolvedValueOnce({ status: 201, commitSha: "abc123def456" });

      const result = await pushNoteToGitHub(
        {
          encryptedCredentials: encryptedToken,
          repo: "octocat/obsidian-vault",
          socialMedia: "youtube",
          category: "../../../../engineering",
          slug: "SQLite WAL Guide",
          markdownContent: "# SQLite WAL Guide\n",
          encryptionKey,
        },
        { putFile: putFileMock },
      );

      expect(putFileMock).toHaveBeenCalledTimes(2);
      expect(putFileMock.mock.calls[0]?.[0]?.path).toBe("youtube/engineering/sqlite-wal-guide.md");
      expect(putFileMock.mock.calls[1]?.[0]?.path).toMatch(/^youtube\/engineering\/sqlite-wal-guide-[0-9a-f]{6}\.md$/);
      expect(result.github_path).toMatch(/^youtube\/engineering\/sqlite-wal-guide-[0-9a-f]{6}\.md$/);
      expect(result.github_commit_sha).toBe("abc123def456");
    });
  });

  describe("Mega Sync Service", () => {
    it("should restore Storage.fromJSON(), reload(), create folder if missing, and upload note", async () => {
      const encryptedSession = encryptSecret(JSON.stringify({ sid: "mega-sid", k: "mega-key" }), encryptionKey);
      const uploadComplete = vi.fn().mockResolvedValue({ nodeId: "mega-node-999" });
      const uploadMock = vi.fn().mockReturnValue({ complete: uploadComplete() });

      const createdSubFolder: MegaFileNodeLike = {
        name: "VideoNotes",
        directory: true,
        children: [],
        upload: uploadMock,
      };
      const rootNode: MegaFileNodeLike = {
        directory: true,
        children: [],
        mkdir: vi.fn().mockResolvedValue(createdSubFolder),
      };

      const result = await pushNoteToMega(
        {
          encryptedCredentials: encryptedSession,
          megaFolder: "/VideoNotes",
          fileName: "sqlite-wal-guide.md",
          content: "# SQLite WAL Guide\n",
          encryptionKey,
        },
        () => ({
          root: rootNode,
          reload: vi.fn().mockResolvedValue(undefined),
        }),
      );

      expect(result).toEqual({ mega_file_id: "mega-node-999" });
      expect(rootNode.mkdir).toHaveBeenCalledWith("VideoNotes");
      expect(uploadMock).toHaveBeenCalledWith(expect.objectContaining({ name: "sqlite-wal-guide.md" }), expect.any(Buffer));
    });

    it("should throw MegaSessionExpiredError when reload() fails due to revoked session", async () => {
      const encryptedSession = encryptSecret(JSON.stringify({ sid: "expired-sid" }), encryptionKey);

      await expect(
        pushNoteToMega(
          {
            encryptedCredentials: encryptedSession,
            megaFolder: "/VideoNotes",
            fileName: "note.md",
            content: "# Note",
            encryptionKey,
          },
          () => ({
            root: { directory: true, children: [] },
            reload: vi.fn().mockRejectedValue(new Error("ESID: Invalid session")),
          }),
        ),
      ).rejects.toThrowError(MegaSessionExpiredError);
    });
  });
});
