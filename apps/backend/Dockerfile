FROM node:20-alpine AS build
WORKDIR /app

# корень workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
RUN pnpm -C apps/backend install --frozen-lockfile

# исходники и сборка
COPY apps/backend apps/backend
RUN pnpm -C apps/backend build

# ---------- runner ----------
FROM node:20-alpine AS runner
ENV NODE_ENV=production

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

# workspace + backend package
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

# ставим ПРОД-зависимости именно backend
RUN pnpm -C apps/backend install --prod --frozen-lockfile

# кладём билд рядом с node_modules
COPY --from=build /app/apps/backend/dist ./apps/backend/dist
COPY apps/backend/prisma ./apps/backend/prisma

# 🔑 ВАЖНОЕ МЕСТО
WORKDIR /app/apps/backend

EXPOSE 3000
CMD ["node", "dist/main.js"]