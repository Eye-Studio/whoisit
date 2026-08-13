ALTER TABLE "User" ADD COLUMN "locationSharingEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "UserLocation" (
    "userId" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UserLocation_pkey" PRIMARY KEY ("userId")
);

CREATE INDEX "UserLocation_updatedAt_idx" ON "UserLocation"("updatedAt");
ALTER TABLE "UserLocation" ADD CONSTRAINT "UserLocation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
