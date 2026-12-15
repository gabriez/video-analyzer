# Task 06: Immutable External Sync (GitHub & Mega)

## Objective

Persist generated Obsidian Markdown notes (and optional normalized video backups) to the user's connected GitHub repository and Mega Sync folder using create-only semantics and decrypted credentials in memory.

## Scope

1. **GitHub Sync Service (`src/services/sync/githubSync.ts`)**:
   - Decrypt user's GitHub OAuth token in memory via `decryptSecret()`.
   - Sanitize AI-generated `social_media`, `category`, and `slug` strictly (`^[a-z0-9-]+$`, strip `..` and `/`) before building the GitHub path so prompt-injected output can never cause path traversal.
   - Commit Markdown note via GitHub Contents API (`PUT /repos/{owner}/{repo}/contents/{social_media}/{category}/{slug}.md`).
   - Enforce **create-only immutability**: if the target path already returns `422` / exists, append a short unique suffix (e.g., `-{shortId}.md`) instead of overwriting existing notes.
   - Return `{ github_path, github_commit_sha }`.
2. **Mega Sync Service (`src/services/sync/megaSync.ts`)**:
   - Decrypt user's serialized Mega session JSON via `decryptSecret()`.
   - Restore connection with `Storage.fromJSON(sessionJson)` and `await storage.reload()`.
   - Locate or create the configured target folder (`metadata_json.mega_folder`), upload the `.md` file (and optionally `normalized.mp4`), and return `{ mega_file_id }`.
   - Handle invalidated/revoked Mega sessions explicitly (throw typed `MegaSessionExpiredError` so the UI can prompt re-linking).

## Acceptance Criteria & Verification

- Unit tests with mocked GitHub HTTP responses verifying collision-safe suffix retry on `422` and zero overwrites (`sha` never passed to overwrite).
- Unit tests with mocked `megajs` `Storage.fromJSON()` verifying upload flow and explicit error handling when `reload()` fails due to revoked session.
