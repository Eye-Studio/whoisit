ALTER TABLE "User"
ADD COLUMN "firstName" TEXT,
ADD COLUMN "lastName" TEXT;

UPDATE "User"
SET
  "firstName" = NULLIF(split_part(trim("displayName"), ' ', 1), ''),
  "lastName" = NULLIF(trim(substr(trim("displayName"), length(split_part(trim("displayName"), ' ', 1)) + 1)), '')
WHERE "displayName" IS NOT NULL
  AND trim("displayName") <> '';
