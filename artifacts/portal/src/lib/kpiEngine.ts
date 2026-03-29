/**
 * KPI Calculation Engine — Frontend copy
 * Mirrors artifacts/api-server/src/lib/kpiEngine.ts exactly.
 * Types, configs, and formatting helpers used by the War Room UI.
 */

export type KpiUnit = "currency" | "count" | "percentage";
export type KpiAggregation = "sum" | "average" | "latest";

export interface KpiConfig {
  key: string;
  label: string;
  description: string;
  target: number;
  weight: number;
  unit: KpiUnit;
  aggregation: KpiAggregation;
  inputHint?: string;
}

export interface GuildConfig {
  id: string;
  label: string;
  emoji: string;
  kpis: KpiConfig[];
}

export interface KpiResult {
  config: KpiConfig;
  actual: number;
  score: number;
  weightedScore: number;
  progressPct: number;
  hasData: boolean;
}

export interface GuildScore {
  guildId: string;
  totalWeightedScore: number;
  bossHealthPct: number;
  kpis: KpiResult[];
}

export const MAX_SCORE_RATIO = 1.5;

export const GUILD_CONFIGS: GuildConfig[] = [
  {
    id: "Sales",
    label: "Sales Guild",
    emoji: "💼",
    kpis: [
      { key: "S1", label: "New Sales Revenue (ACV)", description: "Cumulative new Annual Contract Value closed this quarter.", target: 750_000, weight: 0.30, unit: "currency", aggregation: "sum", inputHint: "e.g. 125000" },
      { key: "S2", label: "New Logos Acquired", description: "Number of net-new client logos signed this quarter.", target: 6, weight: 0.20, unit: "count", aggregation: "sum", inputHint: "e.g. 2" },
      { key: "S3", label: "Average Deal Margin", description: "Average gross margin % across deals closed this quarter.", target: 15, weight: 0.10, unit: "percentage", aggregation: "average", inputHint: "e.g. 18" },
      { key: "S4", label: "T2 Qualified Meetings", description: "Total qualified Tier-2 prospect meetings held this quarter.", target: 60, weight: 0.20, unit: "count", aggregation: "sum", inputHint: "e.g. 15" },
      { key: "S5", label: "Pipeline Health (Active Opps)", description: "Current number of active pipeline opportunities (point-in-time).", target: 15, weight: 0.20, unit: "count", aggregation: "latest", inputHint: "e.g. 12" },
    ],
  },
  {
    id: "Account Management",
    label: "Account Management Guild",
    emoji: "🤝",
    kpis: [
      { key: "AM1", label: "Net Revenue Retention (NRR)", description: "Percentage of existing revenue retained including expansions.", target: 100, weight: 0.20, unit: "percentage", aggregation: "latest", inputHint: "e.g. 103" },
      { key: "AM2", label: "Upselling Revenue", description: "Total upsell/expansion revenue added this quarter.", target: 325_000, weight: 0.20, unit: "currency", aggregation: "sum", inputHint: "e.g. 80000" },
      { key: "AM3", label: "Collection On Time", description: "Percentage of invoices collected by their due date.", target: 90, weight: 0.20, unit: "percentage", aggregation: "average", inputHint: "e.g. 87" },
      { key: "AM4", label: "Client Satisfaction Score", description: "Average CSAT/NPS score from client surveys this quarter.", target: 80, weight: 0.10, unit: "percentage", aggregation: "latest", inputHint: "e.g. 85" },
      { key: "AM5", label: "Client Engagement Rate", description: "Percentage of clients actively engaged (QBRs, check-ins done).", target: 100, weight: 0.06, unit: "percentage", aggregation: "latest", inputHint: "e.g. 90" },
      { key: "AM6", label: "Client Visits Completed", description: "Percentage of planned client site visits completed.", target: 100, weight: 0.06, unit: "percentage", aggregation: "average", inputHint: "e.g. 75" },
      { key: "AM7", label: "Account Stability Score", description: "Percentage of accounts classified as stable (no churn risk).", target: 100, weight: 0.06, unit: "percentage", aggregation: "latest", inputHint: "e.g. 95" },
      { key: "AM8", label: "Payment Terms Compliance", description: "Percentage of clients paying within agreed payment terms.", target: 100, weight: 0.06, unit: "percentage", aggregation: "average", inputHint: "e.g. 88" },
      { key: "AM9", label: "Client Audit Score", description: "Score from internal client account audits.", target: 100, weight: 0.06, unit: "percentage", aggregation: "latest", inputHint: "e.g. 92" },
    ],
  },
  {
    id: "HR Operations",
    label: "HR Operations Guild",
    emoji: "🛡️",
    kpis: [
      { key: "HR1", label: "Existing Employee Retention", description: "Percentage of existing employees retained this quarter.", target: 90, weight: 0.30, unit: "percentage", aggregation: "average", inputHint: "e.g. 92" },
      { key: "HR2", label: "New Employee Retention", description: "Percentage of new hires still employed after 90 days.", target: 90, weight: 0.15, unit: "percentage", aggregation: "average", inputHint: "e.g. 88" },
      { key: "HR3", label: "Resignation Notification SLA", description: "Percentage of resignations handled within required notice period.", target: 100, weight: 0.10, unit: "percentage", aggregation: "average", inputHint: "e.g. 100" },
      { key: "HR4", label: "Leadership Retention", description: "Percentage of leadership positions retained (target: 3/3 = 100%).", target: 100, weight: 0.10, unit: "percentage", aggregation: "latest", inputHint: "e.g. 100" },
      { key: "HR5", label: "Timesheet Submission to Finance", description: "Percentage of timesheets submitted on time to Finance.", target: 100, weight: 0.10, unit: "percentage", aggregation: "average", inputHint: "e.g. 95" },
      { key: "HR6", label: "Employee Survey Score", description: "Score from quarterly employee engagement/satisfaction survey.", target: 100, weight: 0.125, unit: "percentage", aggregation: "latest", inputHint: "e.g. 80" },
      { key: "HR7", label: "Internal HR Audit Score", description: "Score achieved in the quarterly internal HR compliance audit.", target: 100, weight: 0.125, unit: "percentage", aggregation: "latest", inputHint: "e.g. 90" },
    ],
  },
];

export const GUILD_MAP: Record<string, GuildConfig> = Object.fromEntries(
  GUILD_CONFIGS.map(g => [g.id, g])
);

export function getQuarter(month: number): number {
  return Math.ceil(month / 3);
}

export function getQuarterMonths(quarter: number): [number, number, number] {
  const start = (quarter - 1) * 3 + 1;
  return [start, start + 1, start + 2];
}

export function currentQuarter(): { year: number; quarter: number } {
  const now = new Date();
  return { year: now.getFullYear(), quarter: getQuarter(now.getMonth() + 1) };
}

export function formatActual(value: number, unit: KpiUnit): string {
  if (unit === "currency") {
    if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
    if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}k`;
    return `$${value.toFixed(0)}`;
  }
  if (unit === "percentage") return `${value.toFixed(1)}%`;
  return value.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

export function formatTarget(value: number, unit: KpiUnit): string {
  return formatActual(value, unit);
}

export function quarterLabel(year: number, quarter: number): string {
  return `Q${quarter} ${year}`;
}

export function getBossHealthTier(pct: number): { label: string; color: string; glow: string; bgClass: string } {
  if (pct >= 120) return { label: "LEGENDARY", color: "#fcd34d", glow: "#fcd34d55", bgClass: "from-amber-950 to-amber-900" };
  if (pct >= 90)  return { label: "DOMINATING", color: "#4ade80", glow: "#22c55e44", bgClass: "from-emerald-950 to-emerald-900" };
  if (pct >= 70)  return { label: "ON TRACK",   color: "#60a5fa", glow: "#3b82f633", bgClass: "from-blue-950 to-blue-900" };
  if (pct >= 50)  return { label: "AT RISK",    color: "#fb923c", glow: "#f9731633", bgClass: "from-orange-950 to-orange-900" };
  return               { label: "CRITICAL",    color: "#f87171", glow: "#ef444433", bgClass: "from-red-950 to-red-900" };
}
