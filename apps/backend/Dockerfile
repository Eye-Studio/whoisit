FROM node:20-alpine AS build
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json
COPY apps/backend apps/backend

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
RUN pnpm -C apps/backend install --frozen-lockfile
RUN pnpm -C apps/backend prisma:gen || true
RUN pnpm -C apps/backend build:prod

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# bundle
COPY --from=build /app/apps/backend/dist/bundle.cjs ./bundle.cjs

# prisma runtime assets (если prisma используется)
COPY --from=build /app/apps/backend/prisma ./prisma
COPY --from=build /app/apps/backend/node_modules ./node_modules

EXPOSE 3000
CMD ["node", "bundle.cjs"]