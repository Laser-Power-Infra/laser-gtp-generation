-- CreateTable
CREATE TABLE "SmartsheetGtp" (
    "id" TEXT NOT NULL,
    "docketNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "SmartsheetGtp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SmartsheetGtp_docketNumber_idx" ON "SmartsheetGtp"("docketNumber");
