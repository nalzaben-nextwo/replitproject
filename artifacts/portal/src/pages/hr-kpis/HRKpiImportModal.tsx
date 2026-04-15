import React, { useCallback, useRef, useState } from "react";
import { Download, Upload, X, CheckCircle, AlertCircle, FileSpreadsheet } from "lucide-react";
import { cn } from "@/lib/utils";
import * as XLSX from "xlsx";

// ─── Template definition ────────────────────────────────────────────────────
interface TemplateField {
  kpiCode: string;
  kpiId: number;
  field: string;
  dbKey: string;
  notes: string;
  isYesNo?: boolean;
  q4Only?: boolean;
  skipQ1?: boolean;
}

const TEMPLATE_FIELDS: TemplateField[] = [
  // HR1
  { kpiCode: "HR1", kpiId: 1, field: "Approved Exclusions",       dbKey: "exclusions",              notes: "Employees excluded from cohort (e.g. long-term leave)" },
  { kpiCode: "HR1", kpiId: 1, field: "Voluntary Resignations",    dbKey: "voluntary_resignations",  notes: "Number of voluntary resignations this quarter" },
  // HR2
  { kpiCode: "HR2", kpiId: 2, field: "Mark as N/A",               dbKey: "na",                      notes: 'Enter YES if no probation completions. Always N/A in Q1.', isYesNo: true, skipQ1: true },
  { kpiCode: "HR2", kpiId: 2, field: "Passed Probation",          dbKey: "passed_probation",        notes: "Employees who successfully passed probation",              skipQ1: true },
  { kpiCode: "HR2", kpiId: 2, field: "Left After Probation",      dbKey: "left_after_probation",    notes: "Employees who left after completing probation",            skipQ1: true },
  // HR3
  { kpiCode: "HR3", kpiId: 3, field: "Total Resignations",        dbKey: "total_resignations",      notes: "Total resignations received this quarter" },
  { kpiCode: "HR3", kpiId: 3, field: "Notified Within 2 Hours",   dbKey: "notified_within_2h",      notes: "Resignations where client was notified within 2 hours" },
  // HR4
  { kpiCode: "HR4", kpiId: 4, field: "Leaders Retained",          dbKey: "leaders_retained",        notes: "Number of named critical leaders still active this quarter" },
  // HR6
  { kpiCode: "HR6", kpiId: 6, field: "Mark as N/A",               dbKey: "na",                      notes: "Enter YES if survey is not applicable this quarter", isYesNo: true },
  { kpiCode: "HR6", kpiId: 6, field: "Survey Deployed On Time",   dbKey: "deployed",                notes: "Enter YES or NO", isYesNo: true },
  { kpiCode: "HR6", kpiId: 6, field: "Employees Surveyed",        dbKey: "employees_surveyed",      notes: "Total employees included in the survey" },
  { kpiCode: "HR6", kpiId: 6, field: "Responses Received",        dbKey: "responses",               notes: "Number of survey responses received" },
  { kpiCode: "HR6", kpiId: 6, field: "Action Plan Submitted",     dbKey: "action_plan",             notes: "Enter YES or NO", isYesNo: true },
  // HR7
  { kpiCode: "HR7", kpiId: 7, field: "Documented Processes",      dbKey: "documented_processes",    notes: "Q1 target: 5 docs. Q2-Q4 target: 9 docs." },
  { kpiCode: "HR7", kpiId: 7, field: "Total Audit Findings",      dbKey: "total_findings",          notes: "Total number of audit findings this quarter" },
  { kpiCode: "HR7", kpiId: 7, field: "Findings Closed On Time",   dbKey: "findings_closed",         notes: "Number of findings closed within deadline" },
  { kpiCode: "HR7", kpiId: 7, field: "Audit Rating (Q4 only)",    dbKey: "audit_rating",            notes: "Q4 only: Effective | Satisfactory | Needs Improvement", q4Only: true },
];

// ─── Generate Excel template ────────────────────────────────────────────────
export function downloadTemplate(quarter: number, year: number) {
  const wb = XLSX.utils.book_new();

  // Build rows
  const header = [`HR KPI Data Entry Template — Q${quarter} ${year}`, "", "", ""];
  const subhead = ["Fill in the Value column and upload this file back to the HR KPIs page.", "", "", ""];
  const blank   = ["", "", "", ""];
  const cols    = ["KPI Code", "Field", "Value", "Notes"];

  const dataRows: (string | number)[][] = TEMPLATE_FIELDS
    .filter(f => {
      if (f.skipQ1 && quarter === 1) return false;
      if (f.q4Only && quarter !== 4) return false;
      return true;
    })
    .map(f => [f.kpiCode, f.field, "", f.notes]);

  const ws = XLSX.utils.aoa_to_sheet([header, subhead, blank, cols, ...dataRows]);

  // Column widths
  ws["!cols"] = [{ wch: 12 }, { wch: 32 }, { wch: 18 }, { wch: 58 }];
  // Lock rows 1-4 as header (freeze pane)
  ws["!freeze"] = { xSplit: 0, ySplit: 4 };

  XLSX.utils.book_append_sheet(wb, ws, "HR KPI Data");
  XLSX.writeFile(wb, `HR_KPI_Template_Q${quarter}_${year}.xlsx`);
}

// ─── Parse imported Excel ────────────────────────────────────────────────────
type ParsedKpiData = Record<number, Record<string, unknown>>;

interface ParseResult {
  data: ParsedKpiData;
  rows: { kpiCode: string; field: string; value: string | number; dbKey: string; kpiId: number }[];
  warnings: string[];
}

function parseExcel(file: File): Promise<ParseResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const buf = e.target?.result as ArrayBuffer;
        const wb  = XLSX.read(buf, { type: "array" });
        const ws  = wb.Sheets[wb.SheetNames[0]];
        const raw = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, defval: "" }) as string[][];

        // Find header row (contains "KPI Code" in col 0)
        const headerIdx = raw.findIndex(r => String(r[0]).toLowerCase().includes("kpi code"));
        if (headerIdx === -1) {
          reject(new Error("Could not find the data header row. Make sure you are using the downloaded template."));
          return;
        }

        const dataRows = raw.slice(headerIdx + 1).filter(r => r[0] && r[1]);
        const warnings: string[] = [];
        const rows: ParseResult["rows"] = [];
        const data: ParsedKpiData = {};

        for (const row of dataRows) {
          const kpiCode = String(row[0]).trim().toUpperCase();
          const fieldName = String(row[1]).trim();
          const rawVal  = row[2];

          const def = TEMPLATE_FIELDS.find(
            f => f.kpiCode === kpiCode && f.field.toLowerCase() === fieldName.toLowerCase()
          );
          if (!def) {
            warnings.push(`Unrecognized row: "${kpiCode} / ${fieldName}" — skipped`);
            continue;
          }

          if (rawVal === "" || rawVal === undefined || rawVal === null) continue;

          let value: unknown = rawVal;
          if (def.isYesNo) {
            value = String(rawVal).toLowerCase().startsWith("y") || rawVal === true || rawVal === 1;
          } else if (def.dbKey === "audit_rating") {
            value = String(rawVal).trim();
          } else {
            const n = Number(rawVal);
            if (isNaN(n)) {
              warnings.push(`"${fieldName}" expects a number — "${rawVal}" skipped`);
              continue;
            }
            value = n;
          }

          if (!data[def.kpiId]) data[def.kpiId] = {};
          data[def.kpiId][def.dbKey] = value;
          rows.push({ kpiCode: def.kpiCode, field: def.field, value: String(rawVal), dbKey: def.dbKey, kpiId: def.kpiId });
        }

        resolve({ data, rows, warnings });
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsArrayBuffer(file);
  });
}

// ─── Modal component ─────────────────────────────────────────────────────────
interface Props {
  quarter: number;
  year: number;
  onClose: () => void;
  onApply: (data: ParsedKpiData) => Promise<void>;
}

export function HRKpiImportModal({ quarter, year, onClose, onApply }: Props) {
  const [dragging,  setDragging]  = useState(false);
  const [parsed,    setParsed]    = useState<ParseResult | null>(null);
  const [parseErr,  setParseErr]  = useState<string | null>(null);
  const [applying,  setApplying]  = useState(false);
  const [applied,   setApplied]   = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    setParseErr(null);
    setParsed(null);
    try {
      const result = await parseExcel(file);
      setParsed(result);
    } catch (err: unknown) {
      setParseErr(err instanceof Error ? err.message : "Failed to parse file");
    }
  }, []);

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  async function apply() {
    if (!parsed) return;
    setApplying(true);
    try {
      await onApply(parsed.data);
      setApplied(true);
      setTimeout(onClose, 1200);
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-lg text-foreground">Import Excel Data</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Q{quarter} {year} · HR KPIs</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-lg hover:bg-white/[0.06]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

          {/* Step 1 — Download template */}
          <div className="roblox-card p-4 space-y-2.5">
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">Step 1 — Download the template</p>
            <p className="text-sm text-foreground/80">
              Download the pre-formatted Excel template for Q{quarter} {year}, fill in your numbers, then upload it below.
            </p>
            <button
              onClick={() => downloadTemplate(quarter, year)}
              className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm"
            >
              <Download className="w-4 h-4" /> Download Q{quarter} {year} Template
            </button>
          </div>

          {/* Step 2 — Upload */}
          <div className="space-y-2">
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">Step 2 — Upload your filled file</p>
            <div
              className={cn(
                "border-2 border-dashed rounded-xl px-6 py-10 text-center cursor-pointer transition-all",
                dragging ? "border-primary bg-primary/10" : "border-border hover:border-primary/50 hover:bg-white/[0.03]"
              )}
              onDragOver={e => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => fileRef.current?.click()}
            >
              <FileSpreadsheet className="w-10 h-10 mx-auto mb-3 text-muted-foreground/50" />
              <p className="text-sm font-bold text-foreground">Drop your Excel file here or click to browse</p>
              <p className="text-xs text-muted-foreground mt-1">.xlsx or .xls files only</p>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
              />
            </div>

            {parseErr && (
              <div className="flex items-start gap-2 text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
                <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <p className="text-sm font-medium">{parseErr}</p>
              </div>
            )}
          </div>

          {/* Step 3 — Preview */}
          {parsed && parsed.rows.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                Step 3 — Review &amp; Apply ({parsed.rows.length} field{parsed.rows.length !== 1 ? "s" : ""} found)
              </p>

              {parsed.warnings.length > 0 && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2.5 space-y-1">
                  {parsed.warnings.map((w, i) => (
                    <p key={i} className="text-xs text-amber-400 flex items-center gap-1.5">
                      <AlertCircle className="w-3 h-3 flex-shrink-0" /> {w}
                    </p>
                  ))}
                </div>
              )}

              <div className="border border-border rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-white/[0.04] border-b border-border">
                      <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">KPI</th>
                      <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Field</th>
                      <th className="text-right px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.map((r, i) => (
                      <tr key={i} className={cn("border-b border-border/40", i % 2 === 0 ? "" : "bg-white/[0.01]")}>
                        <td className="px-3 py-2 font-mono font-black text-primary/80">{r.kpiCode}</td>
                        <td className="px-3 py-2 text-foreground font-medium">{r.field}</td>
                        <td className="px-3 py-2 text-right font-bold text-foreground">{r.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {parsed && parsed.rows.length === 0 && (
            <div className="flex items-center gap-2 text-muted-foreground bg-white/[0.03] border border-border rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <p className="text-sm">No filled values found in the file. Make sure you filled the Value column.</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border flex-shrink-0">
          <button onClick={onClose} className="roblox-btn text-sm">Cancel</button>
          {applied ? (
            <div className="flex items-center gap-2 text-emerald-400 font-black text-sm">
              <CheckCircle className="w-4 h-4" /> Applied!
            </div>
          ) : (
            <button
              onClick={apply}
              disabled={!parsed || parsed.rows.length === 0 || applying}
              className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              {applying ? "Applying…" : `Apply ${parsed?.rows.length ?? 0} Field${parsed?.rows.length !== 1 ? "s" : ""}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
