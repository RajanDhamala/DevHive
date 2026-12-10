ALTER TABLE "OwnerSession"
ADD COLUMN "encryptedGitHubToken" TEXT,
ADD COLUMN "githubTokenExpiresAt" TIMESTAMP(3);
