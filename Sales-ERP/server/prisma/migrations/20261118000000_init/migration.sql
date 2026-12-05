-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'SALES', 'VIEWER', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "TxStatus" AS ENUM ('PENDING', 'DISPATCHED', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('ACTIVE', 'LOST', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ComplaintPriority" AS ENUM ('AWAITING_MD', 'CRITICAL', 'NORMAL');

-- CreateEnum
CREATE TYPE "ComplaintStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "StepKind" AS ENUM ('ORDER', 'COMPLAINT');

-- CreateEnum
CREATE TYPE "StepResult" AS ENUM ('ON_TIME', 'LATE');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "username" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "parties" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "invoiceNo" TEXT NOT NULL,
    "sellingParty" TEXT NOT NULL,
    "partyKey" TEXT NOT NULL,
    "transport" TEXT,
    "item" TEXT NOT NULL,
    "packing" TEXT,
    "qty" DECIMAL(14,3) NOT NULL,
    "purchasedParty" TEXT,
    "warehouse" TEXT,
    "purchasePrice" DECIMAL(14,2),
    "sellingPrice" DECIMAL(14,2),
    "salesPerson" TEXT,
    "status" "TxStatus" NOT NULL DEFAULT 'PENDING',
    "remarks" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "party" TEXT NOT NULL,
    "partyKey" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "packing" TEXT,
    "qty" DECIMAL(14,3),
    "unit" TEXT,
    "source" TEXT,
    "salesPerson" TEXT,
    "invoiceNo" TEXT,
    "status" "OrderStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentStep" INTEGER NOT NULL DEFAULT 0,
    "stepStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lostReason" TEXT,
    "lostRemark" TEXT,
    "lostAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Complaint" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invoiceNo" TEXT NOT NULL,
    "party" TEXT NOT NULL,
    "partyKey" TEXT NOT NULL,
    "contact" TEXT,
    "item" TEXT,
    "issue" TEXT NOT NULL,
    "description" TEXT,
    "priority" "ComplaintPriority" NOT NULL DEFAULT 'AWAITING_MD',
    "status" "ComplaintStatus" NOT NULL DEFAULT 'OPEN',
    "currentStep" INTEGER NOT NULL DEFAULT 0,
    "stepStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Complaint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StepLog" (
    "id" SERIAL NOT NULL,
    "kind" "StepKind" NOT NULL,
    "recordId" INTEGER NOT NULL,
    "stepNo" INTEGER NOT NULL,
    "stage" TEXT NOT NULL,
    "stepName" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "plannedHours" DOUBLE PRECISION NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),
    "doneById" INTEGER,
    "doneByName" TEXT,
    "result" "StepResult",

    CONSTRAINT "StepLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Counter" (
    "name" TEXT NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "Counter_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE INDEX "Transaction_date_idx" ON "Transaction"("date");

-- CreateIndex
CREATE INDEX "Transaction_partyKey_idx" ON "Transaction"("partyKey");

-- CreateIndex
CREATE INDEX "Transaction_status_idx" ON "Transaction"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_invoiceNo_item_key" ON "Transaction"("invoiceNo", "item");

-- CreateIndex
CREATE UNIQUE INDEX "Order_code_key" ON "Order"("code");

-- CreateIndex
CREATE INDEX "Order_status_idx" ON "Order"("status");

-- CreateIndex
CREATE INDEX "Order_partyKey_idx" ON "Order"("partyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Complaint_code_key" ON "Complaint"("code");

-- CreateIndex
CREATE INDEX "Complaint_status_idx" ON "Complaint"("status");

-- CreateIndex
CREATE INDEX "Complaint_partyKey_idx" ON "Complaint"("partyKey");

-- CreateIndex
CREATE INDEX "StepLog_kind_recordId_idx" ON "StepLog"("kind", "recordId");

-- CreateIndex
CREATE INDEX "StepLog_owner_idx" ON "StepLog"("owner");

-- CreateIndex
CREATE INDEX "StepLog_doneAt_idx" ON "StepLog"("doneAt");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StepLog" ADD CONSTRAINT "StepLog_doneById_fkey" FOREIGN KEY ("doneById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

