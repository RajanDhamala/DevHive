CREATE TYPE "ProjectCheckoutStatus" AS ENUM ('QUEUED', 'CLONING', 'READY', 'FAILED');

ALTER TABLE "Project"
ADD COLUMN "checkoutStatus" "ProjectCheckoutStatus",
ADD COLUMN "checkoutAt" TIMESTAMP(3);

CREATE INDEX "Project_checkoutStatus_checkoutAt_idx" ON "Project"("checkoutStatus", "checkoutAt");
