-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "scheduledFor" TEXT;

-- CreateIndex
CREATE INDEX "Order_scheduledFor_idx" ON "Order"("scheduledFor");
