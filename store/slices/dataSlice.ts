import {
  createSlice, createEntityAdapter, createAsyncThunk, createSelector,
  PayloadAction,
} from "@reduxjs/toolkit";
import type { DocketRecord, ChildItem, ReviewStep, AutoGtpSummary, GtpSource } from "@/types";
import { generateChildItems } from "@/lib/child-data";
import { toast } from "sonner";
import { apiFetch, apiError } from "@/lib/api-fetch";

export const dataAdapter = createEntityAdapter<DocketRecord>({
  sortComparer: (a, b) => a.docketNumber.localeCompare(b.docketNumber),
});

type DataState = ReturnType<typeof dataAdapter.getInitialState> & {
  loading: boolean;
  /** Why the list could not be loaded; shown in the table instead of "No records found". */
  loadError: string | null;
  loaded: boolean;
  syncing: boolean;
  childItems: Record<string, ChildItem[]>;
  /** Session-only per-record docx page orientation. Not persisted. */
  recordOrientations: Record<string, "portrait" | "landscape">;
  /** Source picked for a docket that has both Excel files and an AUTO GTP draft. */
  recordSources: Record<string, GtpSource>;
};

const initialState: DataState = {
  ...dataAdapter.getInitialState(),
  loading: false,
  loadError: null,
  loaded: false,
  syncing: false,
  childItems: {},
  recordOrientations: {},
  recordSources: {},
};

function defaults(docketNumber: string): Partial<DocketRecord> {
  return {
    excelFiles: [],
    titleBlockMode: "standard",
    titleBlockCustomRows: [],
    docxStatus: "not_generated",
  };
}

function ensureChildItems(state: DataState, id: string) {
  if (!state.childItems[id]) {
    const children = generateChildItems(parseInt(id), id);
    if (children.length > 0) state.childItems[id] = children;
  }
}

interface DbRecord {
  id: string;
  docketNumber: string;
  utility: string;
  partyName: string;
  projectRefNo: string;
  loiNo: string;
  Project: string;
  enquiryTenderNo: string;
  generationVersion: number;
  titleBlockMode: string | null;
  titleBlockCustomRows: unknown;
  createdAt: string;
  updatedAt: string;
  attachments: { id: string; name: string; url: string }[];
  review?: ReviewStep | null;
  autoGtp?: AutoGtpSummary | null;
  realGtps?: { id: string; name: string }[];
}

function toDocketRecord(r: DbRecord, existing: DocketRecord | undefined): DocketRecord {
  const rawRows = Array.isArray(r.titleBlockCustomRows) ? r.titleBlockCustomRows : [];
  const customRows = rawRows.map((row) => ({
    label: (row as { label?: string } | null)?.label ?? "",
    value: (row as { value?: string } | null)?.value ?? "",
  }));
  return {
    id: r.id,
    docketNumber: r.docketNumber,
    utility: r.utility,
    partyName: r.partyName,
    projectRefNo: r.projectRefNo,
    loiNo: r.loiNo ?? "",
    project: r.Project ?? "",
    enquiryTenderNo: r.enquiryTenderNo,
    generationVersion: r.generationVersion ?? 0,
    excelFiles: existing?.excelFiles ?? r.attachments.map((a) => ({ id: a.id, name: a.name, url: a.url })),
    titleBlockMode: (existing?.titleBlockMode ??
      (r.titleBlockMode === "custom" || r.titleBlockMode === "none" ? r.titleBlockMode : "standard")) as DocketRecord["titleBlockMode"],
    titleBlockCustomRows: existing?.titleBlockCustomRows ?? customRows,
    docxStatus: (existing?.docxStatus as DocketRecord["docxStatus"]) ?? "not_generated",
    docxGeneratedAt: existing?.docxGeneratedAt,
    docxProgress: existing?.docxProgress,
    review: r.review ?? null,
    autoGtp: r.autoGtp ?? null,
    realGtps: r.realGtps ?? [],
  };
}

export const fetchRecords = createAsyncThunk("data/fetchRecords", async () => {
  console.log("[Redux] fetchRecords thunk called");
  const res = await apiFetch("/api/records");
  if (!res.ok) throw new Error(await apiError(res));
  const data = await res.json();
  console.log("[Redux] fetchRecords got", data.records?.length ?? 0, "records");
  return data.records as DbRecord[];
});

export const syncSmartsheet = createAsyncThunk("data/syncSmartsheet", async (_, { getState }) => {
  console.log("[Redux] syncSmartsheet thunk called");
  const res = await apiFetch("/api/records", { method: "POST" });
  if (!res.ok) throw new Error(await apiError(res));
  const data = await res.json();
  console.log("[Redux] syncSmartsheet completed:", data.syncedCount, "synced,", data.records?.length ?? 0, "total records");
  if (data.warning) toast.warning(data.warning);
  return {
    records: data.records as DbRecord[],
    syncedCount: data.syncedCount as number,
  };
});

export const updateRecordField = createAsyncThunk(
  "data/updateRecordField",
  async ({ id, field, value }: { id: string; field: string; value: unknown }, { rejectWithValue }) => {
    const res = await apiFetch("/api/records", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, field, value }),
    });
    if (!res.ok) return rejectWithValue(await apiError(res));
    return { id, field, value };
  }
);

export const deleteRecordFile = createAsyncThunk(
  "data/deleteRecordFile",
  async ({ recordId, attachmentId }: { recordId: string; attachmentId: string }, { rejectWithValue }) => {
    const res = await apiFetch("/api/upload", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attachmentId }),
    });
    if (!res.ok) return rejectWithValue(await apiError(res));
    return { recordId, attachmentId };
  }
);

const dataSlice = createSlice({
  name: "data",
  initialState,
  reducers: {
    setChildItems(state, action: PayloadAction<{ id: string; children: ChildItem[] }>) {
      state.childItems[action.payload.id] = action.payload.children;
    },
    setRecordOrientation(
      state,
      action: PayloadAction<{ id: string; orientation: "portrait" | "landscape" }>
    ) {
      state.recordOrientations[action.payload.id] = action.payload.orientation;
    },
    setRecordSource(state, action: PayloadAction<{ id: string; source: GtpSource }>) {
      state.recordSources[action.payload.id] = action.payload.source;
    },
    setRecordAutoGtp(state, action: PayloadAction<{ id: string; autoGtp: AutoGtpSummary | null }>) {
      const { id, autoGtp } = action.payload;
      const hasDraft = autoGtp?.status === "done" || !!state.entities[id]?.autoGtp?.hasDraft;
      dataAdapter.updateOne(state, { id, changes: { autoGtp: autoGtp && { ...autoGtp, hasDraft } } });
    },
    /** The server already saved the new version while generating; this only updates the row. */
    setGenerationVersion(state, action: PayloadAction<{ id: string; version: number }>) {
      dataAdapter.updateOne(state, { id: action.payload.id, changes: { generationVersion: action.payload.version } });
    },
    setRecordReview(state, action: PayloadAction<{ id: string; review: ReviewStep }>) {
      const { id, review } = action.payload;
      const current = state.entities[id]?.generationVersion ?? 0;
      dataAdapter.updateOne(state, {
        id,
        // Mailing for review generates a new version of the document.
        changes: { review, generationVersion: Math.max(current, review.version) },
      });
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchRecords.pending, (state) => { console.log("[Redux] fetchRecords pending"); state.loading = true; state.loadError = null; })
      .addCase(fetchRecords.fulfilled, (state, action) => {
        console.log("[Redux] fetchRecords fulfilled —", action.payload.length, "records from API");
        const records: DocketRecord[] = action.payload.map((r) => toDocketRecord(r, undefined));
        console.log("[Redux] mapped to", records.length, "DocketRecords");
        dataAdapter.setAll(state, records);
        state.loading = false;
        state.loaded = true;
        records.forEach((r) => ensureChildItems(state, r.id));
      })
      .addCase(fetchRecords.rejected, (state, action) => {
        console.error("[Redux] fetchRecords rejected:", action.error);
        state.loading = false;
        state.loadError = action.error.message || "Unknown error";
      })
      .addCase(syncSmartsheet.pending, (state) => { console.log("[Redux] syncSmartsheet pending"); state.syncing = true; })
      .addCase(syncSmartsheet.fulfilled, (state, action) => {
        console.log("[Redux] syncSmartsheet fulfilled —", action.payload.records.length, "records");
        const records: DocketRecord[] = action.payload.records.map((r) =>
          toDocketRecord(r, state.entities[r.id] as DocketRecord | undefined)
        );
        console.log("[Redux] merged to", records.length, "DocketRecords");
        dataAdapter.setAll(state, records);
        state.syncing = false;
        state.loaded = true;
        records.forEach((r) => ensureChildItems(state, r.id));
      })
      .addCase(syncSmartsheet.rejected, (state, action) => {
        console.error("[Redux] syncSmartsheet rejected:", action.error);
        state.syncing = false;
        toast.error("Sync failed", { description: action.error.message });
      })
      .addCase(updateRecordField.fulfilled, (state, action) => {
        const { id, field, value } = action.payload;
        dataAdapter.updateOne(state, { id, changes: { [field]: value } as Partial<DocketRecord> });
        toast.success(`Updated ${field}`);
      })
      .addCase(updateRecordField.rejected, (_, action) => {
        toast.error("Failed to update field", {
          description: action.payload as string ?? "Unknown error",
        });
      })
      .addCase(deleteRecordFile.pending, (_, action) => {
        toast.loading("Deleting file...", { id: `delete-${action.meta.arg.attachmentId}` });
      })
      .addCase(deleteRecordFile.fulfilled, (state, action) => {
        const { recordId, attachmentId } = action.payload;
        const record = state.entities[recordId];
        if (record) {
          dataAdapter.updateOne(state, {
            id: recordId,
            changes: {
              excelFiles: record.excelFiles.filter((f) => f.id !== attachmentId),
            },
          });
        }
        toast.success("File deleted", { id: `delete-${attachmentId}` });
      })
      .addCase(deleteRecordFile.rejected, (_, action) => {
        toast.error("Failed to delete file", {
          id: `delete-${action.meta.arg.attachmentId}`,
          description: action.payload as string ?? "Unknown error",
        });
      });
  },
});

export const { setChildItems, setRecordOrientation, setRecordReview, setGenerationVersion, setRecordSource, setRecordAutoGtp } = dataSlice.actions;

import type { RootState } from "@/store";
const dataSelectors = dataAdapter.getSelectors<RootState>((s) => s.data);

export const {
  selectAll: selectAllRecords,
  selectById: selectRecordById,
  selectIds: selectRecordIds,
} = dataSelectors;

export const selectRecordsLoading = (state: RootState) => state.data.loading;
export const selectRecordsLoadError = (state: RootState) => state.data.loadError;
export const selectRecordsLoaded = (state: RootState) => state.data.loaded;
export const selectRecordsSyncing = (state: RootState) => state.data.syncing;
export const selectChildItems = (state: RootState) => state.data.childItems;
export const selectChildrenByParentId = (parentId: string) =>
  (state: RootState) => state.data.childItems[parentId] || [];
export const selectRecordOrientations = (state: RootState) => state.data.recordOrientations;
/** Which sources a docket can be generated from, and the one in use: the pick if still possible, else Excel first. */
export function gtpSources(record: DocketRecord, picked?: GtpSource): { excel: boolean; auto: boolean; source: GtpSource } {
  const excel = record.excelFiles.length > 0;
  const auto = !!record.autoGtp?.hasDraft;
  const source = picked === "auto" && auto ? "auto" : picked === "excel" && excel ? "excel" : excel || !auto ? "excel" : "auto";
  return { excel, auto, source };
}
export const selectRecordSource = (id: string) => (state: RootState) => state.data.recordSources[id];
export const selectRecordOrientation = (id: string) =>
  (state: RootState) => state.data.recordOrientations[id] ?? "portrait";

export const selectAllDenormalized = createSelector(
  [selectAllRecords, selectChildItems],
  (records, childItems) =>
    records.map((rec) => ({
      ...rec,
      childItems: childItems[rec.id] || [],
    }))
);

export default dataSlice.reducer;
