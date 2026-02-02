FROM node:20-alpine AS build
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
RUN pnpm -C apps/backend install --frozen-lockfile

COPY apps/backend apps/backend

# ✅ prisma client generate (build env)
RUN pnpm -C apps/backend prisma:gen

RUN pnpm -C apps/backend build

FROM node:20-alpine AS runner
ENV NODE_ENV=production

RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

RUN pnpm -C apps/backend install --prod --frozen-lockfile

# ✅ prisma client generate (runtime env)
COPY apps/backend/prisma ./apps/backend/prisma
RUN pnpm -C apps/backend prisma:gen

# dist рядом с node_modules
COPY --from=build /app/apps/backend/dist ./apps/backend/dist

WORKDIR /app/apps/backend
EXPOSE 3000
CMD ["node", "dist/main.js"]