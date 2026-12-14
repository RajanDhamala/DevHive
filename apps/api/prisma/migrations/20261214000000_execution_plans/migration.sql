-- AlterTable
ALTER TABLE "RoadmapGeneration" ADD COLUMN     "execution" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "acceptance" TEXT,
ADD COLUMN     "milestone" TEXT,
ADD COLUMN     "planId" UUID,
ADD COLUMN     "proposedCommit" TEXT,
ADD COLUMN     "step" INTEGER;

-- CreateTable
CREATE TABLE "ExecutionPlan" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "roadmapRevision" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "client" TEXT NOT NULL,
    "steps" JSONB NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExecutionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_TaskPrerequisites" (
    "A" UUID NOT NULL,
    "B" UUID NOT NULL,

    CONSTRAINT "_TaskPrerequisites_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExecutionPlan_projectId_roadmapRevision_key" ON "ExecutionPlan"("projectId", "roadmapRevision");

-- CreateIndex
CREATE INDEX "_TaskPrerequisites_B_index" ON "_TaskPrerequisites"("B");

-- CreateIndex
CREATE UNIQUE INDEX "Task_planId_step_key" ON "Task"("planId", "step");

-- AddForeignKey
ALTER TABLE "ExecutionPlan" ADD CONSTRAINT "ExecutionPlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ExecutionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_TaskPrerequisites" ADD CONSTRAINT "_TaskPrerequisites_A_fkey" FOREIGN KEY ("A") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_TaskPrerequisites" ADD CONSTRAINT "_TaskPrerequisites_B_fkey" FOREIGN KEY ("B") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
