CREATE TABLE "IosPushToken" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IosPushToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IosPushToken_token_key" ON "IosPushToken"("token");

CREATE INDEX "IosPushToken_userId_idx" ON "IosPushToken"("userId");

ALTER TABLE "IosPushToken" ADD CONSTRAINT "IosPushToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
