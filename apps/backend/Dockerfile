# =========================
# BUILD
# =========================
FROM node:20-bookworm-slim AS build
WORKDIR /app

# OpenSSL нужен уже на стадии генерации prisma/билда, иначе prisma будет гадать
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Workspace manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

# pnpm
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

# install deps for backend (incl dev deps to build)
RUN pnpm -C apps/backend install --frozen-lockfile

# sources
COPY apps/backend apps/backend

# generate prisma client in build (ok)
RUN pnpm -C apps/backend prisma:gen

# build nest -> dist
RUN pnpm -C apps/backend build


# =========================
# RUNTIME
# =========================
FROM node:20-bookworm-slim AS runner
ENV NODE_ENV=production
WORKDIR /app

# Prisma needs openssl at runtime (and to generate engines correctly)
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# pnpm
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

# Workspace manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

# Install prod deps for backend only
RUN pnpm -C apps/backend install --prod --frozen-lockfile

# Prisma schema (needed for migrate/seed; and for generate in runtime)
COPY apps/backend/prisma ./apps/backend/prisma
COPY apps/backend/scripts ./apps/backend/scripts

# Generate Prisma client/engines in the SAME environment that will run the app
RUN pnpm -C apps/backend prisma:gen

# App dist next to backend deps
COPY --from=build /app/apps/backend/dist ./apps/backend/dist

# Run from backend folder so Node resolves deps from apps/backend/node_modules
WORKDIR /app/apps/backend

EXPOSE 3000
CMD ["node", "dist/main.js"]
