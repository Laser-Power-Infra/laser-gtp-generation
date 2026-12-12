import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fetchAllRecords, SmartsheetRecord } from "@/lib/smartsheet";
import { fetchGtpAttachments } from "@/lib/auto-gtp/sources";

/** Every docket with its files and the latest step of its review flow. */
async function allRecords() {
  const [records, steps, runs, drafts, gtps] = await Promise.all([
    prisma.docketRecord.findMany({
      orderBy: { docketNumber: "asc" },
      include: { attachments: { select: { id: true, name: true, url: true } } },
    }),
    // The list must still load before the GtpMail migration is applied.
    prisma.gtpMail
      .findMany({
        orderBy: { createdAt: "desc" },
        distinct: ["recordId"],
        select: { recordId: true, stage: true, version: true, sentTo: true, createdAt: true },
      })
      .catch(() => []),
    // Summary only: the draft and the tender page text stay in the table. Same fail-safe as above.
    prisma.autoGtpRun
      .findMany({
        orderBy: { createdAt: "desc" },
        distinct: ["recordId"],
        select: { recordId: true, status: true, step: true, message: true, counts: true, createdAt: true },
      })
      .catch(() => []),
    prisma.autoGtpRun
      .findMany({ where: { status: "done" }, distinct: ["recordId"], select: { recordId: true } })
      .catch(() => []),
    prisma.smartsheetGtp.findMany({ orderBy: { name: "asc" } }).catch(() => []),
  ]);
  const realGtps = new Map<string, { id: string; name: string }[]>();
  for (const { docketNumber, id, name } of gtps) realGtps.set(docketNumber, [...(realGtps.get(docketNumber) ?? []), { id, name }]);
  const hasDraft = new Set(drafts.map((d) => d.recordId));
  const latestRun = new Map(runs.map(({ recordId, ...run }) => [recordId, { ...run, hasDraft: hasDraft.has(recordId) }]));
  const latest = new Map(steps.map(({ recordId, ...step }) => [recordId, step]));
  return records.map((r) => ({
    ...r,
    review: latest.get(r.id) ?? null,
    autoGtp: latestRun.get(r.id) ?? null,
    realGtps: realGtps.get(r.docketNumber ?? "") ?? [],
  }));
}

export async function GET() {
  console.log("[API] GET /api/records called");
  try {
    const records = await allRecords();
    console.log("[API] GET result:", records.length, "records found");
    return NextResponse.json({ records });
  } catch (error) {
    console.error("[API] GET /api/records error:", error);
    return NextResponse.json(
      { error: "Failed to fetch records" },
      { status: 500 }
    );
  }
}

const ALLOWED_FIELDS = new Set(["loiNo", "project", "projectRefNo", "partyName", "docketNumber", "utility", "enquiryTenderNo", "excelFiles", "docxStatus", "generationVersion", "titleBlockMode", "titleBlockCustomRows"]);

const VIRTUAL_FIELDS = new Set(["excelFiles", "docxStatus"]);

const FIELD_MAP: Record<string, string> = {
  project: "Project",
};

export async function PATCH(request: Request) {
  try {
    const { id, field, value } = await request.json();
    if (!id || !field) {
      return NextResponse.json({ error: "Missing id or field" }, { status: 400 });
    }
    if (!ALLOWED_FIELDS.has(field)) {
      return NextResponse.json({ error: `Field '${field}' is not updatable` }, { status: 400 });
    }
    if (VIRTUAL_FIELDS.has(field)) {
      return NextResponse.json({ success: true });
    }
    const dbField = FIELD_MAP[field] ?? field;
    await prisma.docketRecord.update({
      where: { id },
      data: { [dbField]: value },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[API] PATCH /api/records error:", error);
    return NextResponse.json(
      { error: "Failed to update record" },
      { status: 500 }
    );
  }
}

export async function POST() {
  console.log("[API] POST /api/records called (sync)");
  try {
    // The attachment list is read alongside the sheet. Its failure must not stop the docket sync.
    const [smartsheetRecords, gtpFiles] = await Promise.all([
      fetchAllRecords(),
      fetchGtpAttachments().catch((error) => { console.error("[API] GTP attachments not read:", error); return null; }),
    ]);
    console.log("[API] Fetched", smartsheetRecords.length, "records from Smartsheet");

    if (smartsheetRecords.length === 0) {
      console.warn("[API] No records returned from Smartsheet");
      return NextResponse.json({ records: await allRecords(), syncedCount: 0 });
    }

    // 1. Fetch all existing records from DB (1 query)
    const existingRecords = await prisma.docketRecord.findMany();
    const existingMap = new Map(existingRecords.map((r) => [r.docketNumber, r]));
    console.log("[API] Existing DB records:", existingRecords.length);

    // 2. Separate into new and updated
    const toCreate: { docketNumber: string; utility: string; partyName: string; projectRefNo: string; enquiryTenderNo: string }[] = [];
    const toUpdate: { id: string; data: { utility: string; partyName: string; projectRefNo: string; enquiryTenderNo: string } }[] = [];

    for (const sr of smartsheetRecords) {
      const existing = existingMap.get(sr.docketNumber);
      if (existing) {
        const changed =
          existing.utility !== sr.utility ||
          existing.partyName !== sr.partyName ||
          existing.projectRefNo !== sr.projectRefNo ||
          existing.enquiryTenderNo !== sr.enquiryTenderNo;
        if (changed) {
          toUpdate.push({ id: existing.id, data: { utility: sr.utility, partyName: sr.partyName, projectRefNo: sr.projectRefNo, enquiryTenderNo: sr.enquiryTenderNo } });
        }
      } else {
        toCreate.push({ docketNumber: sr.docketNumber, utility: sr.utility, partyName: sr.partyName, projectRefNo: sr.projectRefNo, enquiryTenderNo: sr.enquiryTenderNo });
      }
    }

    // 3. Bulk insert new records (1 query)
    if (toCreate.length > 0) {
      console.log("[API] Creating", toCreate.length, "new records");
      await prisma.docketRecord.createMany({ data: toCreate, skipDuplicates: true });
    }

    // 4. Bulk update changed records (single transaction = 1 network round trip)
    if (toUpdate.length > 0) {
      console.log("[API] Updating", toUpdate.length, "changed records");
      await prisma.$transaction(
        toUpdate.map((u) =>
          prisma.docketRecord.update({ where: { id: u.id }, data: u.data })
        ),{
          timeout: 100000
        }
      );
    }

    // 5. Replace the list of GTP files found in Smartsheet (shown beside the generated GTP for comparing).
    let warning: string | undefined;
    if (gtpFiles) {
      const docketOfRow = new Map(smartsheetRecords.map((sr) => [sr.rowId, sr.docketNumber]));
      const data = gtpFiles.flatMap(({ id, name, rowId }) => {
        const docketNumber = docketOfRow.get(rowId);
        return docketNumber ? [{ id, name, docketNumber }] : [];
      });
      await prisma
        .$transaction([prisma.smartsheetGtp.deleteMany(), prisma.smartsheetGtp.createMany({ data, skipDuplicates: true })])
        .catch((error) => {
          console.error("[API] Smartsheet GTP list not saved:", error);
          warning = "Dockets synced, but the Smartsheet GTP list was not saved. Apply the add_smartsheet_gtp migration.";
        });
    } else {
      warning = "Dockets synced, but the Smartsheet attachments could not be read.";
    }

    const syncedCount = toCreate.length + toUpdate.length;
    console.log("[API] Synced:", syncedCount, "records (created:", toCreate.length, "updated:", toUpdate.length, ")");

    const records = await allRecords();
    console.log("[API] Returning", records.length, "records from DB after sync");

    return NextResponse.json({ records, syncedCount, warning });
  } catch (error) {
    console.error("[API] POST /api/records error:", error);
    return NextResponse.json(
      { error: "Sync failed" },
      { status: 500 }
    );
  }
}
