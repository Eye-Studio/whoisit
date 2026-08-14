ALTER TABLE "ProximityEncounter"
ADD COLUMN "notifiedUserA" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "notifiedUserB" BOOLEAN NOT NULL DEFAULT false;

UPDATE "ProximityEncounter"
SET "notifiedUserA" = false, "notifiedUserB" = false;
