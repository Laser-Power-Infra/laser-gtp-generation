"use client";

import React, { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, apiError } from "@/lib/api-fetch";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setRecordAutoGtp, selectRecordOrientation } from "@/store/slices/dataSlice";
import type { DocketRecord } from "@/types";

/** AUTO GTP of one docket: start a run, watch its progress, download the internal draft. */
export function AutoGtpCell({ record }: { record: DocketRecord }) {
  const dispatch = useAppDispatch();
  const orientation = useAppSelector(selectRecordOrientation(record.id));
  const [busy, setBusy] = useState(false);
  const run = record.autoGtp;
  const running = run?.status === "running";

  // While a run is in progress, ask for its progress every few seconds.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const res = await apiFetch(`/api/auto-gtp?recordId=${record.id}`).catch(() => null);
      const data = res?.ok ? await res.json().catch(() => null) : null;
      if (data?.run) dispatch(setRecordAutoGtp({ id: record.id, autoGtp: data.run }));
    }, 4000);
    return () => clearInterval(timer);
  }, [running, record.id, dispatch]);

  const start = async () => {
    setBusy(true);
    try {
      const res = await apiFetch("/api/auto-gtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordId: record.id }),
      });
      if (!res.ok) throw new Error(await apiError(res));
      dispatch(setRecordAutoGtp({ id: record.id, autoGtp: (await res.json()).run }));
    } catch (err) {
      toast.error("AUTO GTP did not start", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const downloadDraft = async () => {
    setBusy(true);
    try {
      const res = await apiFetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordId: record.id, orientation, format: "docx", source: "auto-draft" }),
      });
      if (!res.ok) throw new Error(await apiError(res));
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${record.docketNumber}_AUTO_DRAFT.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error("Draft download failed", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const c = run?.counts;
  return (
    <div className="flex flex-col items-start gap-1" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1.5">
        <button
          onClick={start}
          disabled={busy || running || !record.docketNumber}
          className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-lg border border-violet-200 bg-violet-50 hover:bg-violet-100 text-violet-800 cursor-pointer disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed disabled:border-border"
        >
          <Sparkles className="w-3 h-3" />
          {running ? "Running..." : run ? "Run again" : "Generate from data"}
        </button>
        {run?.hasDraft && (
          <button
            onClick={downloadDraft}
            disabled={busy}
            title="Internal draft with sources, tender requirements and flags. Not for the client."
            className="text-xs font-semibold text-[#0f62fe] hover:text-[#1d4ed8] px-1.5 py-0.5 rounded hover:bg-blue-50 cursor-pointer disabled:text-muted-foreground"
          >
            Draft
          </button>
        )}
      </div>
      {running && <span className="text-[10px] text-muted-foreground">{run.step ?? "Working"}</span>}
      {run?.status === "failed" && (
        <span className="text-[10px] text-red-600 line-clamp-2" title={run.message ?? undefined}>
          {run.message ?? "Failed"}
        </span>
      )}
      {run?.status === "done" && c && (
        <span className="text-[10px] text-muted-foreground" title={c.skipped ? `${c.skipped} docket rows skipped (no ERP item)` : undefined}>
          {c.items} {c.items === 1 ? "item" : "items"} · {c.filled} filled · {c.flagged} flagged · {c.missing} blank
        </span>
      )}
    </div>
  );
}
