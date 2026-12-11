-- CreateTable
CREATE TABLE "AutoGtpRun" (
    "id" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "step" TEXT,
    "message" TEXT,
    "counts" JSONB,
    "result" JSONB,
    "pages" JSONB,
    "startedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AutoGtpRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutoGtpRun_recordId_createdAt_idx" ON "AutoGtpRun"("recordId", "createdAt");

-- AddForeignKey
ALTER TABLE "AutoGtpRun" ADD CONSTRAINT "AutoGtpRun_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "DocketRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
