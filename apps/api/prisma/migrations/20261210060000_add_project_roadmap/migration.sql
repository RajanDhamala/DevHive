ALTER TABLE "Project"
ADD COLUMN "roadmapMarkdown" TEXT,
ADD COLUMN "roadmapRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "roadmapUpdatedAt" TIMESTAMP(3);
