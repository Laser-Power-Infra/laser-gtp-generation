import type { GTPTable, GTPCell, GTPCellBorders } from "@/types/gtp-types";
import type { ItemFamily } from "./parse-item";
import type { ErpItem, SheetRow, SfgBom } from "./sources";

export type SourceType = "TENDER" | "ERP" | "SPEC_MASTER" | "BOM" | "SFG" | "TYPE_TEST" | "CONSTANT";
/** OK: has a source and may be printed. FLAGGED: has a source but needs a check. MISSING: no source, left blank. */
export type Status = "OK" | "FLAGGED" | "MISSING";

export interface GtpValue {
  sl: string;
  param: string;
  particulars: string;
  unit: string;
  /** Text, never a number type: units, decimals and symbols stay exactly as the source has them. */
  value: string;
  sourceType?: SourceType;
  sourceRef?: string;
  tenderValue?: string;
  tenderRef?: string;
  status: Status;
  flag?: string;
}

export interface GtpItem {
  title: string;
  erpCode: string;
  flags: string[];
  values: GtpValue[];
}

/** One requirement read from a tender page by the AI, before it is checked. */
export interface Requirement {
  param: string;
  value: string;
  page: number;
  clause: string;
  quote: string;
  file: string;
  /** True when the value sits in the party's GTP schedule / table, not in running text. Its wording wins (rule A5). */
  inGtpTable?: boolean;
}

export interface ClientFormatRow { sl: string; particulars: string; unit: string; param: string }

type ParamDef = [key: string, particulars: string, unit: string];

const CABLE_PARAMS: ParamDef[] = [
  ["manufacturer", "Name of manufacturer", ""],
  ["standard", "Applicable standard", ""],
  ["type", "Type / designation of cable", ""],
  ["kv", "Rated voltage", ""],
  ["cores_size", "No. of cores × size", ""],
  ["cond_material", "Conductor material", ""],
  ["cond_wires", "Min. no. of wires / nominal wire diameter", "Nos. / mm"],
  ["cond_dia", "Conductor diameter (approx.)", "mm"],
  ["cond_res", "Max. DC resistance of conductor at 20 °C", "Ω/km"],
  ["cond_screen", "Conductor screen", ""],
  ["ins_material", "Insulation material", ""],
  ["ins_thk", "Insulation thickness (nominal / minimum)", "mm"],
  ["ins_screen", "Insulation screen (non-metallic)", ""],
  ["metallic_screen", "Metallic screen", ""],
  ["core_id", "Core identification", ""],
  ["filler", "Fillers", ""],
  ["inner_sheath", "Inner sheath material", ""],
  ["inner_sheath_thk", "Inner sheath thickness", "mm"],
  ["armour", "Armour type and material", ""],
  ["armour_size", "Armour wire / strip size", "mm"],
  ["outer_sheath", "Outer sheath material", ""],
  ["outer_sheath_thk", "Outer sheath thickness", "mm"],
  ["od", "Overall diameter (approx.)", "mm"],
  ["weight", "Approx. weight of cable", "kg/km"],
  ["current_rating", "Continuous current rating (ground / air)", "A"],
  ["sc_rating", "Short-circuit rating of conductor for 1 s", "kA"],
  ["bend_radius", "Minimum bending radius", "mm"],
  ["test_voltage", "High voltage test", "kV"],
  ["marking", "Marking / embossing on outer sheath", ""],
  ["drum_length", "Standard length per drum", "m"],
  ["drum", "Drum type and size", ""],
  ["type_test", "Type test report reference", ""],
];

const CONDUCTOR_PARAMS: ParamDef[] = [
  ["manufacturer", "Name of manufacturer", ""],
  ["standard", "Applicable standard", ""],
  ["code_name", "Code name / size of conductor", ""],
  ["stranding", "Stranding: no. of wires / wire diameter", "Nos. / mm"],
  ["area", "Nominal sectional area", "sq. mm"],
  ["overall_dia", "Overall diameter", "mm"],
  ["weight", "Approx. mass", "kg/km"],
  ["uts", "Ultimate tensile strength", "kN"],
  ["cond_res", "Max. DC resistance at 20 °C", "Ω/km"],
  ["modulus", "Final modulus of elasticity", ""],
  ["expansion", "Coefficient of linear expansion", ""],
  ["lay_ratio", "Lay ratio", ""],
  ["zinc", "Zinc coating of steel wires", ""],
  ["drum_length", "Standard length per drum", "m"],
  ["drum", "Drum type and size", ""],
  ["type_test", "Type test report reference", ""],
];

/** Every key the AI may map a tender requirement or a client-format row to. */
export const PARAM_KEYS = [...new Set([...CABLE_PARAMS, ...CONDUCTOR_PARAMS].map(([key]) => key))];
export const PARAM_GUIDE = [...new Map([...CABLE_PARAMS, ...CONDUCTOR_PARAMS].map(([k, p]) => [k, p])).entries()]
  .map(([key, particulars]) => `${key}: ${particulars}`)
  .join("\n");

// Spec v1.1 §4: the only parameters whose guaranteed value may be taken from the tender itself.
// Armour rows (rule A, 18 Dec 2026): the party's own value is copied as written, "(Min.)" and all.
// No IS tolerance is added to it, and Specification Master / ERP are not used for these two rows.
const TENDER_SOURCED = new Set(["standard", "core_id", "marking", "drum_length", "armour", "armour_size"]);

const MISSING_REASON: Record<string, string> = {
  current_rating: "Laser current-rating table not available yet",
  sc_rating: "Short-circuit constants not available yet",
  od: "Needs the IS thickness tables",
  bend_radius: "Needs overall diameter",
  armour: "Not stated in the tender documents read (rule A: no Specification Master / ERP fallback)",
  armour_size: "Not stated in the tender documents read. IS 3975 / IS 7098-2 Table 6 needs the calculated diameter under armour (not built yet)",
  core_id: "Not stated in the tender documents read",
  marking: "Not stated in the tender documents read",
};

// ---------- quote check ----------

const norm = (s: string) => s.toLowerCase().replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").trim();

/**
 * The rule that keeps AI-invented values out: the value must be a piece of the quote,
 * and the quote must be on the cited page of the stored tender text.
 */
export function isVerified(req: Requirement, pages: string[]): boolean {
  const page = pages[req.page - 1];
  const quote = norm(req.quote);
  const value = norm(req.value);
  if (!page || !quote || !value || !norm(page).includes(quote)) return false;
  // Whole numbers only: "200" is not in "2000 m" and "1.5" is not in "11.5". A tolerance ("± 5 %") is not the value.
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, (ch) => `\\${ch}`);
  return new RegExp(`(?<!\\d[.,]?|±\\s?|\\+\\/-\\s?)${escaped}(?!\\d|[.,]\\d)`).test(quote);
}

/** Min / Max qualifier written after a value: "4.0x0.8 (Min.)" -> "min". */
const qualifier = (v: string) => v.match(/\(\s*(min|max)\.?\s*\)/i)?.[1].toLowerCase() ?? "";

/**
 * Rule A5: the same value in different words is not a conflict. Used for the armour size only:
 * "4.0x0.8 (Min.)" and "4 x 0.8 mm" are the same strip. A different number, or "(Min.)" against "(Max.)", is a real difference.
 */
export function sameArmourValue(a: string, b: string): boolean {
  if (norm(a) === norm(b)) return true;
  const numbers = (v: string) => (v.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  const na = numbers(a), nb = numbers(b);
  if (na.length === 0 || na.length !== nb.length || na.some((n, i) => n !== nb[i])) return false;
  const qa = qualifier(a), qb = qualifier(b);
  return !qa || !qb || qa === qb;
}

// ---------- values ----------

export interface ItemData {
  erp: ErpItem;
  family: ItemFamily;
  utility: string;
  spec: (SheetRow & { otherUtility: boolean }) | null;
  bom: SheetRow | null;
  /** Null when the SFG API could not be reached. */
  sfg: SfgBom[] | null;
  typeTests: SheetRow[];
  /** Checked tender requirements of this item, by parameter key. */
  requirements: Map<string, Requirement>;
  clientFormat?: ClientFormatRow[];
}

type Fill = Pick<GtpValue, "value" | "sourceType" | "sourceRef"> & { flag?: string };

/** A sheet row's cell by the start of its header (headers are long and vary in spacing). */
function col(row: SheetRow | null, prefix: string): string {
  if (!row) return "";
  const key = Object.keys(row.data).find((k) => k.toLowerCase().startsWith(prefix.toLowerCase()));
  return key ? row.data[key] : "";
}

function parseSheetDate(text: string): number {
  const m = text.match(/(\d{1,2})[-\s]([A-Za-z]+)[-\s](\d{2,4})/);
  return m ? Date.parse(`${m[1]} ${m[2]} ${m[3].length === 2 ? `20${m[3]}` : m[3]}`) : NaN;
}

function defaultStandard(f: ItemFamily): string {
  if (f.type === "conductor") return { AAAC: "IS 398 (Part 4)", ACSR: "IS 398 (Part 2)", AAC: "IS 398 (Part 1)" }[f.conductor] ?? "";
  if (f.type === "abc") return "IS 14255";
  // Spec v1.1 §4.1 names a default only for these; HT PVC and XLPE above 33 kV stay blank.
  const kv = parseFloat(f.kv);
  if (f.insulation === "PVC") return kv <= 1.1 ? "IS 1554 (Part 1)" : "";
  if (f.insulation === "XLPE") return kv <= 1.1 ? "IS 7098 (Part 1)" : kv <= 33 ? "IS 7098 (Part 2)" : "";
  return "";
}

function fill(key: string, d: ItemData, now: number): Fill | undefined {
  const { erp, family, spec, bom } = d;
  const fromSpec = (prefix: string): Fill | undefined => {
    const value = col(spec, prefix);
    // Spec v1.1 §3.3: the row is matched on item and utility; another utility's construction needs a check.
    const flag = spec?.otherUtility ? `From the Specification Master row of another utility (${spec.data.Utility || "blank"})` : undefined;
    return value ? { value, sourceType: "SPEC_MASTER", sourceRef: spec!.ref, flag } : undefined;
  };
  const fromErp = (value: string): Fill | undefined =>
    value ? { value, sourceType: "ERP", sourceRef: erp.ref } : undefined;
  // Spec v1.1 §4.1: screens are HT only.
  const htOnly = (prefix: string): Fill | undefined =>
    fromSpec(prefix) ??
    (parseFloat(family.kv) <= 1.1
      ? { value: "Not applicable", sourceType: "CONSTANT", sourceRef: "LT cable: screens are HT only (spec v1.1 §4.1)" }
      : undefined);

  switch (key) {
    case "manufacturer":
      return { value: "Laser Power & Infra Limited", sourceType: "CONSTANT", sourceRef: "Company name" };
    case "standard": {
      const value = defaultStandard(family);
      return value ? { value, sourceType: "CONSTANT", sourceRef: "By item type (spec v1.1 §4.1)" } : undefined;
    }
    case "type":
      return fromErp(erp.erpName);
    case "code_name":
      return fromErp(`${family.conductor} ${family.codeName}`.trim());
    case "kv":
      return (
        fromSpec("Voltage Grade") ??
        fromErp(erp.voltage) ??
        (/KV/i.test(erp.erpName)
          ? fromErp(family.kv)
          : { value: family.kv, sourceType: "CONSTANT", sourceRef: "No kV in item name: 1.1 kV (spec v1.1 §4.1)" })
      );
    case "cores_size":
      // The construction as the ERP name writes it, messenger included ("4 CORE X 50 SQ MM + 1 CORE X 16 SQ MM").
      return fromErp(erp.erpName.match(/^[\d.]+\s*CORE.*?SQ\.?\s*MM\.?(?:\s*\+\s*[\d.]+\s*CORE\s*X\s*[\d.]+\s*SQ\.?\s*MM\.?)*/i)?.[0] ?? "");
    case "cond_material":
      return fromSpec("Conductor") ?? fromErp(erp.conductor || family.conductor);
    case "cond_screen":
      return htOnly("Conductor Screening");
    case "ins_material":
      return fromSpec("Insulation") ?? fromErp(family.insulation);
    case "ins_screen":
      return htOnly("Insulation Screening (Non");
    case "metallic_screen":
      return htOnly("Insulation Screening (Metal");
    case "filler":
      return fromSpec("FILLER");
    case "inner_sheath":
      return fromSpec("Inner Sheath");
    case "outer_sheath":
      return fromSpec("Outer Sheath");
    case "stranding":
      return fromErp(family.stranding);
    case "area":
      return fromErp(family.size);
    case "weight": {
      const value = col(bom, "SUM");
      return value
        ? {
            value, sourceType: "BOM", sourceRef: `MASTER BOM ACTUAL › ${bom!.ref}`,
            // Spec v1.1 §5.3: a BOM weight is not printed until it is checked against geometry.
            flag: "BOM weight, not cross-checked with geometry (densities not available yet)",
          }
        : undefined;
    }
    case "drum_length":
      return fromErp(erp.stdLength);
    case "drum": {
      const used = d.sfg?.find((b) => b.drum_code);
      if (used) {
        return {
          value: `${used.drum_name} (${used.drum_code})`,
          sourceType: "SFG",
          sourceRef: `SFG load_bom_data › BOM ${used.bom_id}, contract ${used.contract_no}`,
          flag: "Drum of an earlier factory BOM; capacity for this length not checked (needs overall diameter)",
        };
      }
      const type = fromSpec("PROPOSE DRUM TYPE");
      return type && { ...type, flag: "Drum type only; size needs overall diameter" };
    }
    case "type_test": {
      const latest = [...d.typeTests].sort((a, b) => (parseSheetDate(b.data.Expire) || 0) - (parseSheetDate(a.data.Expire) || 0))[0];
      if (!latest) return undefined;
      const t = latest.data;
      const expiry = parseSheetDate(t.Expire);
      // The sheet often holds the report's file path instead of its number.
      const fromFile = /[\\/]|\.pdf\s*$/i.test(t["Test Certificate No"] ?? "");
      const certNo = (t["Test Certificate No"] ?? "").split(/[\\/]/).pop()!.replace(/\.pdf\s*$/i, "").trim();
      return {
        value: `${t.Laboratory}, report no. ${certNo}, issued ${t.Issued}`,
        sourceType: "TYPE_TEST",
        sourceRef: `NEW TYPE TEST › ${latest.ref}`,
        flag: fromFile
          ? "Report number taken from a file name; check it"
          : Number.isNaN(expiry)
          ? "Validity date not readable; check against the tender"
          : expiry < now
            ? `Report expired on ${t.Expire}`
            : undefined,
      };
    }
  }
  return undefined;
}

/** Things about the item itself that the tech team should look at. */
function itemFlags(d: ItemData): string[] {
  const flags: string[] = [];
  const { spec, family } = d;
  if (!spec) flags.push("Not found in Specification Master");
  else {
    if (spec.otherUtility) flags.push(`Specification Master row is for another utility (${spec.data.Utility || "blank"})`);
    const metal = (s: string) => (/^\s*AL/i.test(s) ? "AL" : /^\s*C(U|OP)/i.test(s) ? "CU" : "");
    const a = metal(family.conductor), b = metal(col(spec, "Conductor"));
    if (a && b && a !== b) flags.push("Item name and Specification Master disagree on conductor material");
    const specKv = parseFloat(col(spec, "Voltage Grade"));
    if (/KV/i.test(d.erp.erpName) && specKv && specKv !== parseFloat(family.kv)) {
      flags.push("Item name and Specification Master disagree on voltage grade");
    }
  }
  if (d.sfg === null) flags.push("SFG data API not reachable; drum data not read");
  return flags;
}

export function buildItem(d: ItemData, now = Date.now()): GtpItem {
  const defs =
    d.family.type !== "conductor"
      ? CABLE_PARAMS
      // Only ACSR has steel wires.
      : CONDUCTOR_PARAMS.filter(([key]) => key !== "zinc" || d.family.conductor === "ACSR");

  const standard = defs.map(([param, particulars, unit], i): GtpValue => {
    const req = d.requirements.get(param);
    const tender = req && {
      tenderValue: req.value,
      tenderRef: `${req.file} p.${req.page}${req.clause ? ` cl. ${req.clause}` : ""}`,
    };
    const base = { sl: String(i + 1), param, particulars, unit, ...tender };

    if (req && TENDER_SOURCED.has(param)) {
      return { ...base, value: req.value, sourceType: "TENDER", sourceRef: tender!.tenderRef, status: "OK" };
    }
    const f = fill(param, d, now);
    if (!f) {
      return { ...base, value: "", status: "MISSING", flag: MISSING_REASON[param] ?? "Reference master not available yet" };
    }
    return { ...base, ...f, status: f.flag ? "FLAGGED" : "OK" };
  });

  // The client's own format decides the rows and their order when the tender gave a blank one.
  const values = d.clientFormat?.length
    ? d.clientFormat.map((row): GtpValue => {
        const match = standard.find((v) => v.param === row.param);
        return match
          ? { ...match, sl: row.sl, particulars: row.particulars, unit: row.unit }
          : { sl: row.sl, param: row.param, particulars: row.particulars, unit: row.unit, value: "", status: "MISSING", flag: "No matching parameter" };
      })
    : standard;

  return {
    title: [d.erp.partyItemName, d.erp.erpName].filter(Boolean).join(" – "),
    erpCode: d.erp.erpCode,
    flags: itemFlags(d),
    values,
  };
}

export function countValues(items: GtpItem[]) {
  const all = items.flatMap((i) => i.values);
  const count = (s: Status) => all.filter((v) => v.status === s).length;
  return { items: items.length, values: all.length, filled: count("OK"), flagged: count("FLAGGED"), missing: count("MISSING") };
}

// ---------- tables in the same shape the Excel upload produces ----------

const THIN: GTPCellBorders = {
  top: { style: "thin", color: "000000" },
  left: { style: "thin", color: "000000" },
  bottom: { style: "thin", color: "000000" },
  right: { style: "thin", color: "000000" },
};
const cell = (text: string, extra: Partial<GTPCell> = {}): GTPCell =>
  ({ text, borders: THIN, wrapText: true, verticalAlign: "middle", ...extra });

/**
 * One table per item. "client": Sl. no., particulars, unit and the values that are OK to print.
 * "internal": every value with its source, the tender requirement and its status.
 */
export function toTables(items: GtpItem[], mode: "client" | "internal"): GTPTable[] {
  const internal = mode === "internal";
  const headers = ["Sl. No.", "Particulars", "Unit", "Guaranteed Value", ...(internal ? ["Source", "Tender Requirement", "Status"] : [])];
  // v1.0 layout: Sl. no. 8 %, Particulars 52 %, Unit 12 %, Guaranteed value 28 %.
  const columnWidths = internal ? [5, 26, 8, 20, 24, 24, 16] : [8, 52, 12, 28];

  return items.map((item, index) => ({
    sheetName: `Item ${index + 1}`,
    sourceFile: "AUTO GTP",
    columnWidths,
    rows: [
      { cells: [cell(item.title, { colspan: headers.length, bold: true, alignment: "center" })] },
      { cells: headers.map((h) => cell(h, { bold: true, alignment: "center" })) },
      ...(internal && item.flags.length
        ? [{ cells: [cell(`Check: ${item.flags.join("; ")}`, { colspan: headers.length })] }]
        : []),
      ...item.values.map((v) => ({
        cells: [
          cell(v.sl, { alignment: "center" }),
          cell(v.particulars),
          cell(v.unit, { alignment: "center" }),
          // The client never sees a value that is flagged.
          cell(internal || v.status === "OK" ? v.value : ""),
          ...(internal
            ? [
                cell(v.sourceType ? `${v.sourceType}: ${v.sourceRef ?? ""}` : ""),
                cell(v.tenderValue ? `${v.tenderValue} (${v.tenderRef})` : ""),
                cell(v.flag ? `${v.status}: ${v.flag}` : v.status),
              ]
            : []),
        ],
      })),
    ],
  }));
}
