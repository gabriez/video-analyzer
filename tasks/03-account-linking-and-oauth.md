# Task 03: Account Linking & OAuth Flows

## Objective

Implement secure linking for GitHub (OAuth 2.0), Mega (`megajs` serialized session), and Telegram (one-time Deep Link OTP token), storing all external secrets encrypted with `AES-256-GCM`.

## Scope

1. **GitHub OAuth 2.0 (`src/services/linking/githubOAuth.ts`)**:
   - Authorization URL generator with CSRF `state` validation and scoped repo permissions.
   - Callback handler exchanging `code` for `access_token`, fetching GitHub user ID, and upserting `oauth_connections` (`provider = 'github'`) with `encryptSecret(accessToken)`.
   - Endpoint to configure target repository (`metadata_json: { repo: "owner/vault" }`).
2. **Mega Session Linking (`src/services/linking/megaLink.ts`)**:
   - Install `megajs`.
   - Endpoint accepting Mega credentials (and optional 2FA code) for **one-time** login via `new Storage({ email, password })`.
   - Wait for `ready`, extract `JSON.stringify(storage.toJSON())`, encrypt with `encryptSecret()`, and store in `oauth_connections` (`provider = 'mega'`, `metadata_json: { mega_folder }`).
   - Never persist or log the user's plaintext password.
3. **Telegram One-Time Deep Link (`src/services/linking/telegramLink.ts`)**:
   - Generate 32 random bytes (`base64url`), store `SHA-256(token)` in `telegram_link_tokens` with 10-minute expiration, and return `https://t.me/<BOT_USERNAME>?start=<OTP_TOKEN>`.
   - Atomic verification helper (`verifyAndConsumeToken(rawToken, telegramChatId)`): inside a SQLite transaction, check `used_at IS NULL AND expires_at > datetime('now')`, set `used_at = datetime('now')`, and upsert `oauth_connections` (`provider = 'telegram'`, `external_id = telegramChatId`).

## Acceptance Criteria & Verification

- Unit/integration tests covering:
  - Telegram OTP expiration, single-use replay rejection, and atomic transaction behavior.
  - Mega linking storing encrypted `toJSON()` payload without password persistence (mocked `megajs` `Storage`).
  - GitHub OAuth callback storing encrypted token and rejecting invalid `state`.
