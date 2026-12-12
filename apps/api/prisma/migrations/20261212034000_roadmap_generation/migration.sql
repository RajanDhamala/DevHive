CREATE TABLE "RoadmapGeneration" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "client" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error" TEXT,

    CONSTRAINT "RoadmapGeneration_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RoadmapGeneration_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "RoadmapGeneration_projectId_key" ON "RoadmapGeneration"("projectId");
