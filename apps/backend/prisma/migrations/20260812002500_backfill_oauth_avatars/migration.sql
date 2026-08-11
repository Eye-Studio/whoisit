UPDATE "User" AS user_profile
SET "avatarUrl" = (
  SELECT account."avatarUrl"
  FROM "OAuthAccount" AS account
  WHERE account."userId" = user_profile."id"
    AND account."avatarUrl" IS NOT NULL
    AND trim(account."avatarUrl") <> ''
  ORDER BY account."createdAt" ASC
  LIMIT 1
)
WHERE user_profile."avatarUrl" IS NULL
  AND EXISTS (
    SELECT 1
    FROM "OAuthAccount" AS account
    WHERE account."userId" = user_profile."id"
      AND account."avatarUrl" IS NOT NULL
      AND trim(account."avatarUrl") <> ''
  );
