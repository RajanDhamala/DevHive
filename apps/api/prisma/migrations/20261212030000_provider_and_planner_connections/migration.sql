-- CreateTable
CREATE TABLE "ProviderConnection" (
    "ownerId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "encryptedKey" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProviderConnection_pkey" PRIMARY KEY ("ownerId","provider")
);

-- CreateTable
CREATE TABLE "PlannerAgent" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "PlannerAgent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadmapDraft" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "agentName" TEXT NOT NULL,
    "markdown" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoadmapDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlannerAgent_tokenHash_key" ON "PlannerAgent"("tokenHash");

-- CreateIndex
CREATE INDEX "PlannerAgent_projectId_idx" ON "PlannerAgent"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "RoadmapDraft_projectId_key" ON "RoadmapDraft"("projectId");

-- AddForeignKey
ALTER TABLE "ProviderConnection" ADD CONSTRAINT "ProviderConnection_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlannerAgent" ADD CONSTRAINT "PlannerAgent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapDraft" ADD CONSTRAINT "RoadmapDraft_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

