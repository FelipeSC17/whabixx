-- AlterTable
ALTER TABLE "Connection" ADD COLUMN     "chatFlowId" INTEGER;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "botFlowId" INTEGER,
ADD COLUMN     "botNodeId" TEXT,
ADD COLUMN     "botRetries" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "outOfHoursNotifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ChatFlow" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "startNodeId" TEXT NOT NULL,
    "nodes" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatFlow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChatFlow_tenantId_name_key" ON "ChatFlow"("tenantId", "name");

-- AddForeignKey
ALTER TABLE "Connection" ADD CONSTRAINT "Connection_chatFlowId_fkey" FOREIGN KEY ("chatFlowId") REFERENCES "ChatFlow"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatFlow" ADD CONSTRAINT "ChatFlow_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
