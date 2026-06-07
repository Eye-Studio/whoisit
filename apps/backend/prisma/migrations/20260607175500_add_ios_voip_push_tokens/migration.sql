CREATE TABLE "IosVoipPushToken" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'production',
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IosVoipPushToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IosVoipPushToken_token_key" ON "IosVoipPushToken"("token");
CREATE INDEX "IosVoipPushToken_userId_idx" ON "IosVoipPushToken"("userId");

ALTER TABLE "IosVoipPushToken" ADD CONSTRAINT "IosVoipPushToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
