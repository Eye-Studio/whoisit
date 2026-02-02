FROM node:20-alpine AS build
WORKDIR /app

# deps for build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
RUN pnpm -C apps/backend install --frozen-lockfile \
  && cp -a apps/backend/node_modules ./node_modules

# build sources
COPY apps/backend apps/backend
RUN pnpm -C apps/backend build

# ---------- runner ----------
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

# ставим зависимости так, чтобы node_modules был в /app
RUN pnpm install --prod --frozen-lockfile

COPY --from=build /app/apps/backend/dist ./dist
COPY apps/backend/prisma ./prisma

EXPOSE 3000
CMD ["node", "dist/main.js"]