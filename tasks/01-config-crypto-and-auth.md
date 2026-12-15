# Task 01: Core Configuration, Crypto & Auth Foundation

## Objective

Establish typed environment validation, `AES-256-GCM` encryption helpers for external credentials, internal service-to-service authentication for n8n, and user authentication for the Next.js control plane.

## Scope

1. **Environment Configuration (`src/config.ts`)**:
   - Update Zod schema to include:
     - `ENCRYPTION_KEY` (64-char hex / 32-byte key for `AES-256-GCM`)
     - `INTERNAL_SERVICE_KEY` (shared secret for `X-Internal-Service-Key`)
     - `GEMINI_API_KEY`
     - `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`
     - `JWT_SECRET` (or session secret for web portal auth)
     - `DATABASE_PATH` (default `./data/app.db`)
     - `MAX_VIDEO_DURATION_SECONDS` and `MAX_VIDEO_SIZE_MB` guardrails
   - Remove obsolete `SPEACHES_URL` and `OPENROUTER_*` variables once migration completes.
2. **AES-256-GCM Crypto Helper (`src/utils/crypto.ts`)**:
   - Implement `encryptSecret(plaintext, hexKey)` and `decryptSecret(payload, hexKey)`.
   - Use 12-byte random IV per encryption, 16-byte `authTag`, and versioned format `v1:<iv>:<authTag>:<ciphertext>` (`base64url`).
   - Fail loudly on invalid key length, malformed payload, or `authTag` verification failure.
3. **Auth Middlewares (`src/middleware/auth.ts`)**:
   - `requireInternalServiceKey`: validates `X-Internal-Service-Key` using timing-safe comparison (`crypto.timingSafeEqual`).
   - `requireUserAuth`: validates web portal user session/JWT and attaches `req.userId`.

## Acceptance Criteria & Verification

- Unit tests in `src/__tests__/crypto.spec.ts` covering round-trip encryption, unique IVs per call, tampered ciphertext/authTag rejection, and invalid key rejection.
- Unit tests in `src/__tests__/config.spec.ts` and `src/__tests__/auth.spec.ts` covering missing env vars, valid/invalid `X-Internal-Service-Key`, and user auth rejection.
- `pnpm type-check && pnpm test:run` passes.
