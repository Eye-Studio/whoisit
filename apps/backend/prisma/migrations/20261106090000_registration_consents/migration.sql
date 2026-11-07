ALTER TABLE "User"
  ADD COLUMN "personalDataConsentAt" TIMESTAMP(3),
  ADD COLUMN "adultConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "marketingConsentUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "registrationConsentVersion" TEXT;
