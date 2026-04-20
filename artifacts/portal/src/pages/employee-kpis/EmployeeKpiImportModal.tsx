import React, { useCallback, useEffect, useRef, useState } from "react";
import { X, CheckCircle, AlertCircle, FileSpreadsheet, Loader2, Info, Plus, User } from "lucide-react";
import { cn } from "@/lib/utils";
import readXlsxFile, { readSheetNames } from "read-excel-file";

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

// ─── Types ───────────────────────────────────────────────────────────────────
const CATEGORIES = ["Recruitment","Training","Compliance","Performance","Operations","HR Process","Client Services","Administration","Competency","Other"];
const UNITS      = ["%","Score (0-10)","Days","Hours","Count","Rating (1-5)","Score (0-100)","JOD","Number"];
const STATUSES   = ["ON_TRACK","AT_RISK","ACHIEVED","MISSED","NA"];

interface ParsedKpi {
  title: string;
  category: string;
  unit: string;
  target: number;
  actual: number | null;
  weight: number;
  status: string;
  notes: string;
  _row: number;
  _warnings: string[];
}

interface AnalysisResult {
  kpis: ParsedKpi[];
  warnings: string[];
  skipped: number;
  detectedName: string | null;
}

type SheetData = Record<string, unknown[][]>;

// ─── Column detection helpers ─────────────────────────────────────────────────
function findCol(header: unknown[], ...keywords: string[]): number {
  return header.findIndex(c =>
    keywords.some(kw => String(c ?? "").toLowerCase().includes(kw.toLowerCase()))
  );
}

/** Scan the first ~15 rows of a sheet looking for an employee name label. */
function detectEmployeeName(rows: unknown[][]): string | null {
  const labelRe = /^(employee\s*name|employee|staff\s*name|staff|name)\s*:?\s*$/i;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const row = rows[i];
    for (let c = 0; c < row.length; c++) {
      const cell = String(row[c] ?? "").trim();
      // Label in this cell, value in the next cell
      if (labelRe.test(cell)) {
        const val = String(row[c + 1] ?? "").trim();
        if (val && val.length > 1 && val.length < 80) return val;
      }
      // "Employee Name: John Doe" all in one cell
      const inlineMatch = cell.match(/^(?:employee\s*name|employee|staff\s*name|name)\s*:\s*(.+)$/i);
      if (inlineMatch?.[1]) {
        const val = inlineMatch[1].trim();
        if (val.length > 1 && val.length < 80) return val;
      }
    }
  }
  return null;
}

function guessCategory(raw: string): string {
  const val = raw.toLowerCase();
  for (const cat of CATEGORIES) {
    if (val.includes(cat.toLowerCase())) return cat;
  }
  if (val.includes("recruit") || val.includes("hire") || val.includes("fill")) return "Recruitment";
  if (val.includes("train") || val.includes("learn") || val.includes("develop")) return "Training";
  if (val.includes("compli") || val.includes("audit")) return "Compliance";
  if (val.includes("perform") || val.includes("eval")) return "Performance";
  if (val.includes("client") || val.includes("customer") || val.includes("sla")) return "Client Services";
  if (val.includes("competenc") || val.includes("skill") || val.includes("behav")) return "Competency";
  return "Performance";
}

function guessUnit(raw: string): string {
  const val = raw.toLowerCase();
  if (val === "%" || val.includes("percent") || val.includes("rate") || val.includes("ratio")) return "%";
  if (val.includes("day")) return "Days";
  if (val.includes("hour")) return "Hours";
  if (val.includes("jod") || val.includes("dinar") || val.includes("currency")) return "JOD";
  if (val.includes("score") && val.includes("10")) return "Score (0-10)";
  if (val.includes("score") && val.includes("100")) return "Score (0-100)";
  if (val.includes("rating") || val.includes("1-5")) return "Rating (1-5)";
  if (val.includes("count") || val.includes("number") || val.includes("no.") || val.includes("#")) return "Count";
  return "%";
}

function guessStatus(actual: number | null, target: number): string {
  if (actual === null) return "ON_TRACK";
  if (!target) return "ON_TRACK";
  const pct = (actual / target) * 100;
  if (pct >= 100) return "ACHIEVED";
  if (pct >= 85)  return "ON_TRACK";
  if (pct >= 70)  return "AT_RISK";
  return "MISSED";
}

function parseStatusText(raw: string): string {
  const val = raw.toLowerCase().replace(/[\s_-]/g, "");
  if (val.includes("achiev") || val === "done" || val === "met") return "ACHIEVED";
  if (val.includes("ontrack") || val.includes("track") || val === "good") return "ON_TRACK";
  if (val.includes("atrisk") || val.includes("risk") || val === "warn") return "AT_RISK";
  if (val.includes("miss") || val === "notmet" || val === "fail") return "MISSED";
  if (val === "na" || val === "n/a" || val === "notapplicable") return "NA";
  return "";
}

// ─── Core analyser ────────────────────────────────────────────────────────────
function analyseWorkbook(sheetNames: string[], sheetData: SheetData): AnalysisResult {
  const warnings: string[] = [];
  let skipped = 0;
  const allKpis: ParsedKpi[] = [];

  // Detect employee name from the first sheet's header section
  const firstSheet = sheetNames[0] ? (sheetData[sheetNames[0]] ?? []) : [];
  const detectedName = detectEmployeeName(firstSheet);

  for (const sheetName of sheetNames) {
    const rows = sheetData[sheetName] ?? [];
    if (rows.length < 2) continue;

    // Find header row — must have at least 2 recognized KPI-related keywords
    const KPI_KEYWORDS = ["title","kpi","name","indicator","target","actual","achievement","score","weight","category","unit","status","notes","goal","metric","result","objective"];
    let headerIdx = -1;
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const row = rows[i];
      const hits = row.filter(c => KPI_KEYWORDS.some(kw => String(c ?? "").toLowerCase().includes(kw))).length;
      if (hits >= 2) { headerIdx = i; break; }
    }
    if (headerIdx < 0) continue;

    const header = rows[headerIdx];

    // Map columns — prefer explicit "description" / "kpi name" over bare "name"
    const descCol     = findCol(header, "kpi description", "kpi name", "description", "kpi title", "title", "indicator", "objective", "metric", "goal");
    const codeCol     = findCol(header, "kpi code", "kpi no", "code", "no.", "sr no", "sn");
    const targetCol   = findCol(header, "target", "goal", "expected", "benchmark");
    const actualCol   = findCol(header, "actual", "achievement", "achieved", "result", "score", "attain", "obtained");
    const weightCol   = findCol(header, "weight", "wt", "importance", "percentage");
    const categoryCol = findCol(header, "category", "type", "section", "area", "group");
    const unitCol     = findCol(header, "unit", "measure", "uom");
    const statusCol   = findCol(header, "status", "state", "flag");
    const notesCol    = findCol(header, "notes", "comment", "remark", "observation", "feedback");

    // Decide which column to use as the KPI title: prefer descCol, fall back to codeCol
    let titleCol = descCol;
    if (titleCol < 0) titleCol = findCol(header, "name");
    if (titleCol < 0) { titleCol = codeCol; }
    if (titleCol < 0) {
      warnings.push(`Sheet "${sheetName}": could not find a KPI title/name column — skipped.`);
      continue;
    }

    // If the primary column looks like it contains only numeric codes, try to
    // find a better description column.
    const sampleValues = rows.slice(headerIdx + 1, headerIdx + 6)
      .map(r => String(r[titleCol] ?? "").trim())
      .filter(Boolean);
    const allNumeric = sampleValues.length > 0 && sampleValues.every(v => /^[\d.]+$/.test(v));
    if (allNumeric && codeCol >= 0 && descCol >= 0 && descCol !== titleCol) {
      // descCol already has a meaningful name column
    } else if (allNumeric && descCol < 0) {
      // look for any column with longer text values
      const altCol = header.findIndex((_, ci) => {
        if (ci === titleCol) return false;
        const vals = rows.slice(headerIdx + 1, headerIdx + 4).map(r => String(r[ci] ?? "").trim()).filter(Boolean);
        return vals.length > 0 && vals.some(v => v.length > 5 && !/^[\d.%]+$/.test(v));
      });
      if (altCol >= 0) titleCol = altCol;
    }

    // Parse data rows
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const row = rows[i];
      const title = String(row[titleCol] ?? "").trim();
      if (!title) { skipped++; continue; }
      // Skip obvious summary/total rows
      if (/^total|^sum|^average|^grand/i.test(title)) { skipped++; continue; }

      const rowWarnings: string[] = [];

      const rawTarget = targetCol >= 0 ? row[targetCol] : "";
      const rawActual = actualCol >= 0 ? row[actualCol] : "";
      const rawWeight = weightCol >= 0 ? row[weightCol] : "";
      const rawCat    = categoryCol >= 0 ? String(row[categoryCol] ?? "") : "";
      const rawUnit   = unitCol >= 0 ? String(row[unitCol] ?? "") : "";
      const rawStatus = statusCol >= 0 ? String(row[statusCol] ?? "") : "";
      const rawNotes  = notesCol >= 0 ? String(row[notesCol] ?? "") : "";

      // Target
      let target = typeof rawTarget === "number" ? rawTarget : parseFloat(String(rawTarget).replace(/[,%]/g, ""));
      if (isNaN(target)) { target = 100; rowWarnings.push(`Target not found — defaulted to 100`); }

      // Actual (may be blank/dash)
      let actual: number | null = null;
      if (rawActual !== "" && rawActual !== null && rawActual !== undefined) {
        const parsed = typeof rawActual === "number" ? rawActual : parseFloat(String(rawActual).replace(/[,%]/g, ""));
        if (!isNaN(parsed)) actual = parsed;
      }

      // Weight
      let weight = typeof rawWeight === "number" ? rawWeight : parseFloat(String(rawWeight).replace(/[,%]/g, ""));
      if (isNaN(weight)) weight = 0;
      if (weight > 1 && weight <= 100) {/* keep as-is */ }
      else if (weight > 0 && weight <= 1) weight = Math.round(weight * 100); // decimal → %

      // Category
      const category = rawCat.trim()
        ? CATEGORIES.includes(rawCat.trim()) ? rawCat.trim() : guessCategory(rawCat)
        : guessCategory(title);

      // Unit
      const unit = rawUnit.trim()
        ? UNITS.includes(rawUnit.trim()) ? rawUnit.trim() : guessUnit(rawUnit)
        : "%";

      // Status
      let status = rawStatus.trim() ? parseStatusText(rawStatus) : "";
      if (!status) status = guessStatus(actual, target);

      allKpis.push({ title, category, unit, target, actual, weight, status, notes: rawNotes, _row: i + 1, _warnings: rowWarnings });
    }
  }

  if (allKpis.length === 0 && warnings.length === 0) {
    warnings.push("No KPI rows found. Make sure your file has a header row with columns like: KPI Title, Target, Actual, Weight, Category.");
  }

  return { kpis: allKpis, warnings, skipped, detectedName };
}

// ─── Status badge ─────────────────────────────────────────────────────────────
const STATUS_STYLES: Record<string, { color: string; bg: string; border: string; label: string }> = {
  ON_TRACK: { label: "On Track",  color: "#60a5fa", bg: "#60a5fa15", border: "#60a5fa40" },
  AT_RISK:  { label: "At Risk",   color: "#fb923c", bg: "#fb923c15", border: "#fb923c40" },
  ACHIEVED: { label: "Achieved",  color: "#4ade80", bg: "#4ade8015", border: "#4ade8040" },
  MISSED:   { label: "Missed",    color: "#f87171", bg: "#f8717115", border: "#f8717140" },
  NA:       { label: "N/A",       color: "#94a3b8", bg: "#94a3b815", border: "#94a3b840" },
};

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_STYLES[status] ?? STATUS_STYLES.NA;
  return (
    <span className="text-[9px] font-black px-2 py-0.5 rounded-full border"
      style={{ color: s.color, background: s.bg, borderColor: s.border }}>
      {s.label}
    </span>
  );
}

// ─── User type for picker ─────────────────────────────────────────────────────
interface UserEntry { id: number; username: string; email: string; departmentId: number | null; }
interface DeptEntry  { id: number; name: string; }

// ─── Modal ────────────────────────────────────────────────────────────────────
interface Props {
  period: string;
  year: number;
  periodNum: number;
  forUserId?: number;
  onClose: () => void;
  onApplied: () => void;
}

export function EmployeeKpiImportModal({ period, year, periodNum, forUserId, onClose, onApplied }: Props) {
  const [dragging,       setDragging]       = useState(false);
  const [analysing,      setAnalysing]      = useState(false);
  const [result,         setResult]         = useState<AnalysisResult | null>(null);
  const [fileName,       setFileName]       = useState("");
  const [error,          setError]          = useState<string | null>(null);
  const [applying,       setApplying]       = useState(false);
  const [applied,        setApplied]        = useState(false);
  const [applyLog,       setApplyLog]       = useState<{ ok: number; fail: number } | null>(null);
  const [users,          setUsers]          = useState<UserEntry[]>([]);
  const [departments,    setDepartments]    = useState<DeptEntry[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<number | undefined>(forUserId);
  const [userSearch,     setUserSearch]     = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  // Fetch users and departments for the employee picker
  useEffect(() => {
    Promise.all([
      fetch(`${API}/api/users`,       { credentials: "include" }).then(r => r.ok ? r.json() : []),
      fetch(`${API}/api/departments`, { credentials: "include" }).then(r => r.ok ? r.json() : []),
    ]).then(([userData, deptData]: [UserEntry[], DeptEntry[]]) => {
      setUsers(Array.isArray(userData) ? userData : []);
      setDepartments(Array.isArray(deptData) ? deptData : []);
    }).catch(() => {});
  }, []);

  // When a file is analysed, if we detect a name and no forUserId, auto-select
  useEffect(() => {
    if (!result?.detectedName || forUserId) return;
    const name = result.detectedName.toLowerCase();
    const match = users.find(u =>
      u.username.toLowerCase().includes(name) ||
      name.includes(u.username.toLowerCase().split(" ")[0] ?? "")
    );
    if (match && !selectedUserId) setSelectedUserId(match.id);
  }, [result, users, forUserId, selectedUserId]);

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    setResult(null);
    setFileName(file.name);
    setAnalysing(true);
    try {
      const sheetNames = await readSheetNames(file);
      const sheetData: SheetData = {};
      for (const name of sheetNames) {
        const rows = await readXlsxFile(file, { sheet: name });
        sheetData[name] = rows.map(row =>
          row.map(cell => (cell === null ? "" : cell))
        );
      }
      setResult(analyseWorkbook(sheetNames, sheetData));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setAnalysing(false);
    }
  }, []);

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  async function apply() {
    if (!result) return;
    setApplying(true);
    let ok = 0, fail = 0;
    await Promise.all(
      result.kpis.map(async kpi => {
        try {
          const body: Record<string, unknown> = {
            title: kpi.title,
            category: kpi.category,
            unit: kpi.unit,
            target: kpi.target,
            actual: kpi.actual,
            weight: kpi.weight,
            status: kpi.status,
            notes: kpi.notes,
            period,
            year,
            period_number: periodNum,
          };
          if (selectedUserId) body.user_id = selectedUserId;
          const res = await fetch(`${API}/api/employee-kpis`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          if (res.ok) ok++; else fail++;
        } catch { fail++; }
      })
    );
    setApplyLog({ ok, fail });
    setApplied(true);
    setApplying(false);
    if (ok > 0) setTimeout(onApplied, 1600);
  }

  const filteredUsers = users.filter(u => {
    const matchesDept = selectedDeptId === null || u.departmentId === selectedDeptId;
    const matchesSearch = !userSearch ||
      u.username.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.email.toLowerCase().includes(userSearch.toLowerCase());
    return matchesDept && matchesSearch;
  });
  const selectedUser = users.find(u => u.id === selectedUserId);

  const periodLabel = period === "quarterly" ? `Q${periodNum}` : period === "monthly"
    ? ["","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][periodNum] ?? `Month ${periodNum}`
    : `Week ${periodNum}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 className="font-black text-lg text-foreground">Import KPIs from Excel</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{periodLabel} {year} · auto-detect columns &amp; bulk create</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-lg hover:bg-white/[0.06]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

          {/* Upload zone */}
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
            {analysing ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="w-10 h-10 text-primary animate-spin" />
                <p className="text-sm font-bold text-foreground">Analysing {fileName}…</p>
                <p className="text-xs text-muted-foreground">Detecting columns and mapping KPI data</p>
              </div>
            ) : fileName && !error ? (
              <div className="flex flex-col items-center gap-2">
                <FileSpreadsheet className="w-9 h-9 text-emerald-400" />
                <p className="text-sm font-bold text-foreground">{fileName}</p>
                <p className="text-xs text-muted-foreground">Click or drop a new file to replace</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <FileSpreadsheet className="w-10 h-10 text-muted-foreground/40" />
                <div>
                  <p className="text-sm font-bold text-foreground">Drop your Excel file here or click to browse</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Any format with columns like: KPI Title, Target, Actual, Weight, Category, Status
                  </p>
                </div>
              </div>
            )}
            <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
          </div>

          {error && (
            <div className="flex items-start gap-2 text-destructive bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="text-sm font-medium">{error}</p>
            </div>
          )}

          {/* Employee selector — always visible so admin can pick/change */}
          <div className="roblox-card px-4 py-3 space-y-2">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-primary flex-shrink-0" />
              <p className="text-xs font-black text-foreground uppercase tracking-wider">Import For Employee</p>
              {result?.detectedName && (
                <span className="text-[10px] text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full font-bold">
                  detected: {result.detectedName}
                </span>
              )}
            </div>
            {selectedUser && !userSearch ? (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center text-primary text-[10px] font-black flex-shrink-0">
                    {selectedUser.username.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-xs font-bold text-foreground">{selectedUser.username}</div>
                    <div className="text-[10px] text-muted-foreground">{selectedUser.email}</div>
                    {selectedUser.departmentId && (() => {
                      const dept = departments.find(d => d.id === selectedUser.departmentId);
                      return dept ? (
                        <div className="text-[10px] text-primary/70 font-bold mt-0.5">{dept.name}</div>
                      ) : null;
                    })()}
                  </div>
                </div>
                {!forUserId && (
                  <button onClick={() => { setSelectedUserId(undefined); setUserSearch(""); setSelectedDeptId(null); }}
                    className="text-[10px] text-muted-foreground hover:text-foreground underline">
                    Change
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {/* Department filter pills */}
                {departments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => setSelectedDeptId(null)}
                      className={cn(
                        "text-[10px] font-black px-2.5 py-1 rounded-full border transition-all",
                        selectedDeptId === null
                          ? "bg-primary/20 text-primary border-primary/40"
                          : "bg-white/[0.04] text-muted-foreground border-border hover:border-primary/30 hover:text-foreground"
                      )}
                    >
                      All
                    </button>
                    {departments.map(dept => (
                      <button
                        key={dept.id}
                        onClick={() => { setSelectedDeptId(dept.id); setUserSearch(""); }}
                        className={cn(
                          "text-[10px] font-black px-2.5 py-1 rounded-full border transition-all",
                          selectedDeptId === dept.id
                            ? "bg-primary/20 text-primary border-primary/40"
                            : "bg-white/[0.04] text-muted-foreground border-border hover:border-primary/30 hover:text-foreground"
                        )}
                      >
                        {dept.name}
                      </button>
                    ))}
                  </div>
                )}
                {/* Search input */}
                <div className="relative">
                  <input
                    type="text"
                    placeholder={selectedDeptId
                      ? `Search in ${departments.find(d => d.id === selectedDeptId)?.name ?? "department"}…`
                      : "Search employee by name or email…"}
                    value={userSearch}
                    onChange={e => setUserSearch(e.target.value)}
                    className="w-full bg-white/[0.05] border border-border rounded-lg px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary/50"
                  />
                  {(userSearch || selectedDeptId !== null) && filteredUsers.length > 0 && (
                    <div className="absolute z-10 top-full mt-1 left-0 right-0 bg-card border border-border rounded-xl shadow-xl max-h-48 overflow-y-auto">
                      {filteredUsers.slice(0, 12).map(u => {
                        const dept = departments.find(d => d.id === u.departmentId);
                        return (
                          <button key={u.id}
                            onClick={() => { setSelectedUserId(u.id); setUserSearch(""); }}
                            className="w-full text-left px-3 py-2 hover:bg-white/[0.05] flex items-center gap-2 text-xs border-b border-border/40 last:border-0">
                            <div className="w-5 h-5 rounded-full bg-primary/20 flex items-center justify-center text-primary text-[9px] font-black flex-shrink-0">
                              {u.username.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-foreground truncate">{u.username}</div>
                              <div className="text-muted-foreground text-[10px] truncate">{u.email}</div>
                            </div>
                            {dept && (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-primary/10 text-primary/70 border border-primary/20 flex-shrink-0">
                                {dept.name}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Warnings */}
          {result && result.warnings.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 space-y-1.5">
              <p className="text-xs font-black uppercase tracking-wider text-amber-400 mb-1">Notes</p>
              {result.warnings.map((w, i) => (
                <p key={i} className="text-xs text-amber-300/90 flex items-start gap-1.5">
                  <Info className="w-3 h-3 flex-shrink-0 mt-0.5" /> {w}
                </p>
              ))}
            </div>
          )}

          {/* Applied result */}
          {applied && applyLog && (
            <div className={cn("flex items-center gap-3 rounded-xl px-4 py-3 border", applyLog.fail === 0 ? "bg-emerald-500/10 border-emerald-500/30" : "bg-amber-500/10 border-amber-500/30")}>
              <CheckCircle className={cn("w-5 h-5 flex-shrink-0", applyLog.fail === 0 ? "text-emerald-400" : "text-amber-400")} />
              <div>
                <p className="text-sm font-black text-foreground">{applyLog.ok} KPI{applyLog.ok !== 1 ? "s" : ""} created successfully</p>
                {applyLog.fail > 0 && <p className="text-xs text-amber-300">{applyLog.fail} failed — check for duplicate titles or missing fields</p>}
              </div>
            </div>
          )}

          {/* Preview table */}
          {result && result.kpis.length > 0 && !applied && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                  {result.kpis.length} KPI{result.kpis.length !== 1 ? "s" : ""} detected
                  {result.skipped > 0 && ` · ${result.skipped} empty row${result.skipped !== 1 ? "s" : ""} skipped`}
                </p>
                <p className="text-[11px] text-muted-foreground/60">
                  Will be added to {periodLabel} {year}
                </p>
              </div>
              <div className="border border-border rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs min-w-[640px]">
                    <thead>
                      <tr className="bg-white/[0.04] border-b border-border">
                        <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">KPI Title</th>
                        <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Category</th>
                        <th className="text-right px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Target</th>
                        <th className="text-right px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Actual</th>
                        <th className="text-right px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Weight</th>
                        <th className="text-center px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Status</th>
                        <th className="text-left px-3 py-2 font-black text-muted-foreground uppercase tracking-wider">Unit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.kpis.map((kpi, i) => (
                        <tr key={i} className={cn("border-b border-border/40", i % 2 === 0 ? "" : "bg-white/[0.01]")}>
                          <td className="px-3 py-2 font-bold text-foreground max-w-[200px]">
                            <div className="truncate">{kpi.title}</div>
                            {kpi._warnings.length > 0 && (
                              <div className="text-amber-400/80 text-[10px] flex items-center gap-1 mt-0.5">
                                <Info className="w-2.5 h-2.5" /> {kpi._warnings[0]}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">{kpi.category}</td>
                          <td className="px-3 py-2 text-right font-mono text-foreground">{kpi.target}</td>
                          <td className="px-3 py-2 text-right font-mono text-foreground">
                            {kpi.actual !== null ? kpi.actual : <span className="text-muted-foreground">—</span>}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-foreground">{kpi.weight}%</td>
                          <td className="px-3 py-2 text-center"><StatusBadge status={kpi.status} /></td>
                          <td className="px-3 py-2 text-muted-foreground">{kpi.unit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground/60">
                Categories and statuses are automatically detected from column names and values. Review before applying.
              </p>
            </div>
          )}

          {result && result.kpis.length === 0 && result.warnings.length === 0 && (
            <div className="flex items-center gap-2 text-muted-foreground bg-white/[0.03] border border-border rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <p className="text-sm">No KPI rows could be detected. Try a file with a clear header row and at least a title and target column.</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border flex-shrink-0">
          <button onClick={onClose} className="roblox-btn text-sm">
            {applied ? "Close" : "Cancel"}
          </button>
          {!applied && (
            <div className="flex flex-col items-end gap-1">
              {!selectedUserId && result && result.kpis.length > 0 && (
                <p className="text-[10px] text-amber-400">Select an employee above to enable import</p>
              )}
              <button
                onClick={apply}
                disabled={!result || result.kpis.length === 0 || applying || analysing || !selectedUserId}
                className="roblox-btn roblox-btn-blue flex items-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {applying ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Creating KPIs…</>
                ) : (
                  <><Plus className="w-4 h-4" /> Create {result?.kpis.length ?? 0} KPI{(result?.kpis.length ?? 0) !== 1 ? "s" : ""}</>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
