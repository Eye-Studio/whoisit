CREATE TABLE "UserOnlineWatch" (
    "id" TEXT NOT NULL,
    "watcherId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "callId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserOnlineWatch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserOnlineWatch_watcherId_subjectId_key" ON "UserOnlineWatch"("watcherId", "subjectId");
CREATE INDEX "UserOnlineWatch_subjectId_createdAt_idx" ON "UserOnlineWatch"("subjectId", "createdAt");

ALTER TABLE "UserOnlineWatch" ADD CONSTRAINT "UserOnlineWatch_watcherId_fkey"
FOREIGN KEY ("watcherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserOnlineWatch" ADD CONSTRAINT "UserOnlineWatch_subjectId_fkey"
FOREIGN KEY ("subjectId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
