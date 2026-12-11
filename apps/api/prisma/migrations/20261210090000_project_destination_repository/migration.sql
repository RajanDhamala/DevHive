ALTER TABLE "Project" ADD COLUMN "destinationRepositoryUrl" TEXT;

UPDATE "Project" AS project
SET "destinationRepositoryUrl" = project."repositoryUrl"
FROM "User" AS owner
WHERE project."ownerId" = owner."id"
  AND project."repositoryUrl" ~* '^https?://github\.com/[a-z0-9-]{1,39}/[a-z0-9_.-]{1,104}/?$'
  AND lower(split_part(project."repositoryUrl", '/', 4)) = lower(owner."githubLogin");
