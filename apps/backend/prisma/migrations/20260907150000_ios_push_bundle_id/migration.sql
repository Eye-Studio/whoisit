-- Existing installations and older clients remain on the original APNs topic.
ALTER TABLE "IosPushToken" ADD COLUMN "bundleId" TEXT NOT NULL DEFAULT 'eye.whoisit';
ALTER TABLE "IosVoipPushToken" ADD COLUMN "bundleId" TEXT NOT NULL DEFAULT 'eye.whoisit';
