FROM node:24-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS deps
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY web/package.json ./web/package.json
RUN pnpm --filter @video-analyzer/web install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/pnpm-workspace.yaml /app/package.json /app/pnpm-lock.yaml ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/web/node_modules ./web/node_modules
COPY web ./web
RUN pnpm --filter @video-analyzer/web build \
    && test -f /app/web/.next/standalone/web/server.js

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/web/.next/standalone ./
COPY --from=builder /app/web/.next/static ./web/.next/static
EXPOSE 3000
# CMD ["ls", "-la", "/app/web"]
CMD ["node", " /app/web/.next/standalone/server.js"]
