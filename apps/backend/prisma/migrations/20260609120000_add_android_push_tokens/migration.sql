CREATE TABLE "AndroidPushToken" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AndroidPushToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AndroidPushToken_token_key" ON "AndroidPushToken"("token");
CREATE INDEX "AndroidPushToken_userId_idx" ON "AndroidPushToken"("userId");

ALTER TABLE "AndroidPushToken" ADD CONSTRAINT "AndroidPushToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
