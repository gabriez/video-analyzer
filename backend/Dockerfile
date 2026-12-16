FROM node:24-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

WORKDIR /app

FROM base AS dependencies
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY backend/package.json ./backend/package.json
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    gcc \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=development
RUN pnpm --filter backend install --frozen-lockfile

FROM dependencies AS build
COPY backend ./backend
RUN pnpm --filter backend build
RUN pnpm --filter backend deploy --prod --legacy /prod \
    && cd /prod/node_modules/sqlite3 \
    && npm_config_build_from_source=true npm run install

FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

# Instalar dependencias de runtime del sistema necesarias para procesamiento de video
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    python3-setuptools \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Instalar yt-dlp y gallery-dl para descarga de medios
RUN pip3 install --no-cache-dir --break-system-packages "yt-dlp[default,curl-cffi]" \
    && pip3 install --no-cache-dir --break-system-packages gallery-dl

COPY --from=build /prod/node_modules ./node_modules
COPY --from=build /prod/package.json ./package.json
COPY --from=build /app/backend/dist ./dist

# Crear directorios para datos SQLite y archivos temporales compartidos
RUN mkdir -p /app/data /app/temp

EXPOSE 3000

# Por defecto arranca la API, pero el mismo Dockerfile sirve para el worker modificando el CMD
CMD ["node", "dist/src/index.js"]
