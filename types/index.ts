export interface ChildItem {
  id: string;
  parentId: string;
  itemName: string;
  status: "pending" | "in_progress" | "completed" | "review";
  assignedTo: string;
  dueDate: string;
}

/** Latest step of a docket's review flow: mailed for review -> approved -> mailed to the client. */
export interface ReviewStep {
  stage: "review" | "approved" | "client";
  version: number;
  sentTo: string | null;
  createdAt: string;
}

/** Latest AUTO GTP run of a docket: progress while running, value counts once done. */
export interface AutoGtpSummary {
  status: "running" | "done" | "failed";
  step: string | null;
  message: string | null;
  counts: { items: number; values: number; filled: number; flagged: number; missing: number; skipped: number } | null;
  createdAt: string;
  /** A finished draft exists, even while a newer run is in progress or has failed. */
  hasDraft?: boolean;
}

/** What the GTP document is built from: the uploaded Excel files or the AUTO GTP draft. */
export type GtpSource = "excel" | "auto";

export interface DocketRecord {
  id: string;
  docketNumber: string;
  utility: string;
  partyName: string;
  projectRefNo: string;
  loiNo: string;
  project: string;
  enquiryTenderNo: string;
  generationVersion: number;
  excelFiles: Array<{ id: string; name: string; url: string }>;
  titleBlockMode: "standard" | "custom" | "none";
  titleBlockCustomRows: Array<{ label: string; value: string }>;
  docxStatus: "download" | "generating" | "not_generated";
  docxGeneratedAt?: string;
  docxProgress?: number;
  childItems?: ChildItem[];
  review?: ReviewStep | null;
  autoGtp?: AutoGtpSummary | null;
  /** GTP-named files attached to the docket's Smartsheet row, as of the last sync. */
  realGtps?: { id: string; name: string }[];
}

export type SortDirection = "asc" | "desc" | null;

export interface SortState {
  field: string;
  direction: SortDirection;
}

export interface FiltersState {
  docketNumber: string;
  partyName: string;
  projectRefNo: string;
  loiNo: string;
  project: string;
  enquiryTenderNo: string;
  /** Dropdown filters: column key -> the values ticked. No entry or an empty list means no filter. */
  values: Record<string, string[]>;
}

/** The columns that have a free-text search box. */
export type TextFilterField = Exclude<keyof FiltersState, "values">;

export interface PaginationState {
  currentPage: number;
  pageSize: number;
}

export interface DialogsState {
  viewDialog: { open: boolean; recordId: string | null };
  editDialog: { open: boolean; recordId: string | null };
  deleteDialog: { open: boolean; recordId: string | null };
}

export interface UIState {
  expandedRows: Record<string, boolean>;
  columnWidths: Record<number, number>;
  editingCell: string | null;
}
