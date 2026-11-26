-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "firstResponseAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AssignmentLog" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "ticketId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssignmentLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "userId" INTEGER,
    "userName" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" INTEGER,
    "label" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssignmentLog_tenantId_createdAt_idx" ON "AssignmentLog"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_action_createdAt_idx" ON "AuditLog"("tenantId", "action", "createdAt");

-- Preenche a primeira resposta humana dos atendimentos já existentes.
UPDATE "Ticket" t SET "firstResponseAt" = sub.first
FROM (
  SELECT m."ticketId", MIN(m."createdAt") AS first
  FROM "Message" m
  WHERE m."fromMe" = true AND (m."userId" IS NOT NULL OR m."senderName" IS NULL)
  GROUP BY m."ticketId"
) sub
WHERE sub."ticketId" = t.id AND t."firstResponseAt" IS NULL;
