CREATE TYPE "OnlineWatchReason" AS ENUM ('OFFLINE', 'BUSY');

ALTER TABLE "UserOnlineWatch"
ADD COLUMN "reason" "OnlineWatchReason" NOT NULL DEFAULT 'OFFLINE';
