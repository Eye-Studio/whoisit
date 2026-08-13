CREATE TYPE "LocationVisibility" AS ENUM ('ALL_FRIENDS', 'SELECTED');
ALTER TABLE "User" ADD COLUMN "locationVisibility" "LocationVisibility" NOT NULL DEFAULT 'ALL_FRIENDS';

CREATE TABLE "LocationShareRecipient" (
    "ownerId" TEXT NOT NULL,
    "viewerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LocationShareRecipient_pkey" PRIMARY KEY ("ownerId", "viewerId")
);

CREATE INDEX "LocationShareRecipient_viewerId_idx" ON "LocationShareRecipient"("viewerId");
ALTER TABLE "LocationShareRecipient" ADD CONSTRAINT "LocationShareRecipient_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LocationShareRecipient" ADD CONSTRAINT "LocationShareRecipient_viewerId_fkey" FOREIGN KEY ("viewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
