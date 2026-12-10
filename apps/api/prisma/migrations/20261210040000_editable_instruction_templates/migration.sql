CREATE TABLE "InstructionTemplate" (
    "ownerId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "markdown" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstructionTemplate_pkey" PRIMARY KEY ("ownerId", "key"),
    CONSTRAINT "InstructionTemplate_markdown_bytes" CHECK (octet_length("markdown") <= 4194304),
    CONSTRAINT "InstructionTemplate_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
