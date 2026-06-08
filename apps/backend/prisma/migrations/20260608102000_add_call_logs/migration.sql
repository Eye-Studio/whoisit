CREATE TYPE "CallDirection" AS ENUM ('INCOMING', 'OUTGOING');

CREATE TYPE "CallOutcome" AS ENUM (
  'RINGING',
  'ANSWERED',
  'INCOMING_MISSED',
  'INCOMING_DECLINED',
  'OUTGOING_CANCELLED',
  'OUTGOING_UNANSWERED',
  'OUTGOING_BUSY'
);

CREATE TABLE "CallLog" (
  "id" TEXT NOT NULL,
  "callId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "peerId" TEXT NOT NULL,
  "direction" "CallDirection" NOT NULL,
  "outcome" "CallOutcome" NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),

  CONSTRAINT "CallLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CallLog_userId_callId_key" ON "CallLog"("userId", "callId");
CREATE INDEX "CallLog_userId_startedAt_idx" ON "CallLog"("userId", "startedAt");
CREATE INDEX "CallLog_peerId_idx" ON "CallLog"("peerId");

ALTER TABLE "CallLog"
  ADD CONSTRAINT "CallLog_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CallLog"
  ADD CONSTRAINT "CallLog_peerId_fkey"
  FOREIGN KEY ("peerId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
