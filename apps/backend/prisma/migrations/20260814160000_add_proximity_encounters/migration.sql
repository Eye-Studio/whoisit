CREATE TABLE "ProximityEncounter" (
    "userAId" TEXT NOT NULL,
    "userBId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastNotifiedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProximityEncounter_pkey" PRIMARY KEY ("userAId", "userBId")
);

CREATE INDEX "ProximityEncounter_active_updatedAt_idx" ON "ProximityEncounter"("active", "updatedAt");
ALTER TABLE "ProximityEncounter" ADD CONSTRAINT "ProximityEncounter_userAId_fkey" FOREIGN KEY ("userAId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProximityEncounter" ADD CONSTRAINT "ProximityEncounter_userBId_fkey" FOREIGN KEY ("userBId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
