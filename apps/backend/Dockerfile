FROM node:20-bookworm-slim AS build
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
RUN pnpm -C apps/backend install --frozen-lockfile

COPY apps/backend apps/backend

# prisma generate в build
RUN pnpm -C apps/backend prisma:gen
RUN pnpm -C apps/backend build

FROM node:20-bookworm-slim AS runner
ENV NODE_ENV=production

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json

RUN pnpm -C apps/backend install --prod --frozen-lockfile

# prisma schema + generate в runtime (в том же окружении)
COPY apps/backend/prisma ./apps/backend/prisma
RUN pnpm -C apps/backend prisma:gen

COPY --from=build /app/apps/backend/dist ./apps/backend/dist

WORKDIR /app/apps/backend
EXPOSE 3000
CMD ["node", "dist/main.js"]