FROM node:20-alpine AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/frontend/package.json apps/frontend/package.json
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
RUN pnpm -C apps/frontend install --frozen-lockfile
COPY apps/frontend apps/frontend
RUN pnpm -C apps/frontend build

FROM nginx:1.27-alpine
COPY apps/frontend/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/frontend/dist /usr/share/nginx/html
EXPOSE 80