import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { attachmentUrl } from "@/lib/auto-gtp/sources";

/** Opens one Smartsheet attachment: Smartsheet's download links expire, so a fresh one is asked for on every click. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^\d+$/.test(id)) return NextResponse.json({ error: "Bad attachment id" }, { status: 400 });
  try {
    // Only the GTP files the sync listed, not every attachment of the sheet.
    if (!(await prisma.smartsheetGtp.findUnique({ where: { id } }))) {
      return NextResponse.json({ error: "Not a GTP file from the last sync" }, { status: 404 });
    }
    const url = await attachmentUrl(id);
    return url ? NextResponse.redirect(url) : NextResponse.json({ error: "Attachment not found in Smartsheet" }, { status: 404 });
  } catch (error) {
    console.error("[API] GET /api/real-gtp error:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Smartsheet could not be read" }, { status: 502 });
  }
}
