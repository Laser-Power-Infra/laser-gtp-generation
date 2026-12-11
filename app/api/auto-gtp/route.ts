import { NextResponse, after } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { buildDraft, type AiCache } from "@/lib/auto-gtp/run";

// Reading the tender documents takes minutes; the work runs after the response, inside this limit.
export const maxDuration = 300;

const STALE_MS = 10 * 60 * 1000;
const SUMMARY = { id: true, recordId: true, status: true, step: true, message: true, counts: true, createdAt: true } as const;

type Summary = { status: string; message: string | null; createdAt: Date };

/** A run whose server stopped mid-way would stay "running" for ever. */
function settled<T extends Summary>(run: T): T {
  return run.status === "running" && Date.now() - run.createdAt.getTime() > STALE_MS
    ? { ...run, status: "failed", message: "The run stopped before it finished. Start it again." }
    : run;
}

const latestRun = (recordId: string) =>
  prisma.autoGtpRun.findFirst({ where: { recordId }, orderBy: { createdAt: "desc" }, select: SUMMARY });

const fail = (error: unknown) => {
  console.error("[AutoGTP]", error);
  // P2021: the table does not exist yet.
  const missing = (error as { code?: string })?.code === "P2021";
  return NextResponse.json(
    { error: missing ? "AUTO GTP needs its database table: apply the add_auto_gtp_run migration" : "AUTO GTP failed to start" },
    { status: missing ? 503 : 500 }
  );
};

/** Progress of the docket's latest run. */
export async function GET(request: Request) {
  const recordId = new URL(request.url).searchParams.get("recordId");
  if (!recordId) return NextResponse.json({ error: "Missing recordId" }, { status: 400 });
  try {
    const run = await latestRun(recordId);
    return NextResponse.json({ run: run && settled(run) });
  } catch (error) {
    return fail(error);
  }
}

/** Starts a run; a second click while one is running returns that one. */
export async function POST(request: Request) {
  const { recordId } = (await request.json().catch(() => ({}))) as { recordId?: string };
  if (!recordId) return NextResponse.json({ error: "Missing recordId" }, { status: 400 });

  try {
    const record = await prisma.docketRecord.findUnique({
      where: { id: recordId },
      select: { docketNumber: true, utility: true },
    });
    if (!record?.docketNumber) return NextResponse.json({ error: "Record has no docket number" }, { status: 404 });

    const current = await latestRun(recordId);
    if (current && settled(current).status === "running") return NextResponse.json({ run: current });

    const { userId } = await auth();
    const run = await prisma.autoGtpRun.create({
      data: { recordId, step: "Starting", startedBy: userId },
      select: SUMMARY,
    });

    after(async () => {
      const save = (data: object) =>
        prisma.autoGtpRun.update({ where: { id: run.id }, data }).catch((e) => console.error("[AutoGTP] save failed", e));
      try {
        // What the AI already read for this docket is not paid for again.
        const earlier = await prisma.autoGtpRun.findFirst({
          where: { recordId, status: "done" },
          orderBy: { createdAt: "desc" },
          select: { result: true },
        });
        const { counts, pages, ...result } = await buildDraft(
          { docketNumber: record.docketNumber!, utility: record.utility ?? "" },
          (step) => save({ step }).then(() => {}),
          (earlier?.result as { aiCache?: AiCache } | null)?.aiCache
        );
        await save({ status: "done", step: null, counts, result, pages, finishedAt: new Date() });
      } catch (error) {
        console.error("[AutoGTP] run failed", error);
        await save({
          status: "failed",
          message: error instanceof Error ? error.message.slice(0, 500) : "Unknown error",
          finishedAt: new Date(),
        });
      }
    });

    return NextResponse.json({ run });
  } catch (error) {
    return fail(error);
  }
}
