# Chat Roulette (WebRTC + Socket.IO)

## Prereqs
- Node 20+
- pnpm
- Docker

## Start Postgres
docker compose up -d

## Install deps
pnpm i

## Backend env
cp apps/backend/.env.example apps/backend/.env

## Prisma
pnpm --filter backend prisma:gen
pnpm --filter backend prisma:push

## Run dev
pnpm dev

Frontend: http://localhost:5173
Backend:  http://localhost:3000