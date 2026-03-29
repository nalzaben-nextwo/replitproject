/**
 * KPI Calculation Engine
 *
 * Rules:
 *  - Score = Actual / Target  (capped at 150%)
 *  - Weighted Score = Score × Weight
 *  - Boss Health = Sum of all Weighted Scores  (0% – 150%)
 *  - Percentage KPIs are stored/entered as 0-100 (e.g. 85 means 85%)
 *  - Currency KPIs are stored as raw numbers (e.g. 500000 = $500,000)
 *  - Count KPIs are stored as raw counts
 *  - Quarter-to-date aggregation: "sum" | "average" | "latest"
 */

export type KpiUnit = "currency" | "count" | "percentage";
export type KpiAggregation = "sum" | "average" | "latest";

export interface KpiConfig {
  key: string;
  label: string;
  description: string;
  target: number;           // expressed in same units as stored value
  weight: number;           // 0.0 – 1.0  (must sum to 1.0 per guild)
  unit: KpiUnit;
  aggregation: KpiAggregation;
  inputHint?: string;       // placeholder text for data entry
}

export interface GuildConfig {
  id: string;               // matches department name in DB
  label: string;
  emoji: string;
  kpis: KpiConfig[];
}

export interface KpiResult {
  config: KpiConfig;
  actual: number;           // QTD actual value
  score: number;            // 0.0 – 1.5  (capped)
  weightedScore: number;    // score × weight
  progressPct: number;      // score × 100  (0 – 150)
  hasData: boolean;
}

export interface GuildScore {
  guildId: string;
  totalWeightedScore: number;   // sum of all weightedScores (0.0 – 1.5)
  bossHealthPct: number;        // totalWeightedScore × 100  (0 – 150)
  kpis: KpiResult[];
}

// ─── Constants ───────────────────────────────────────────────────────────────

export const MAX_SCORE_RATIO = 1.5; // 150% cap

// ─── Guild Definitions ───────────────────────────────────────────────────────

export const GUILD_CONFIGS: GuildConfig[] = [
  {
    id: "Sales",
    label: "Sales Guild",
    emoji: "💼",
    kpis: [
      {
        key: "S1",
        label: "New Sales Revenue (ACV)",
        description: "Cumulative new Annual Contract Value closed this quarter.",
        target: 750_000,
        weight: 0.30,
        unit: "currency",
        aggregation: "sum",
        inputHint: "e.g. 125000",
      },
      {
        key: "S2",
        label: "New Logos Acquired",
        description: "Number of net-new client logos signed this quarter.",
        target: 6,
        weight: 0.20,
        unit: "count",
        aggregation: "sum",
        inputHint: "e.g. 2",
      },
      {
        key: "S3",
        label: "Average Deal Margin",
        description: "Average gross margin % across deals closed this quarter.",
        target: 15,
        weight: 0.10,
        unit: "percentage",
        aggregation: "average",
        inputHint: "e.g. 18 (for 18%)",
      },
      {
        key: "S4",
        label: "T2 Qualified Meetings",
        description: "Total qualified Tier-2 prospect meetings held this quarter.",
        target: 60,
        weight: 0.20,
        unit: "count",
        aggregation: "sum",
        inputHint: "e.g. 15",
      },
      {
        key: "S5",
        label: "Pipeline Health (Active Opps)",
        description: "Current number of active pipeline opportunities (point-in-time).",
        target: 15,
        weight: 0.20,
        unit: "count",
        aggregation: "latest",
        inputHint: "e.g. 12",
      },
    ],
  },
  {
    id: "Account Management",
    label: "Account Management Guild",
    emoji: "🤝",
    kpis: [
      {
        key: "AM1",
        label: "Net Revenue Retention (NRR)",
        description: "Percentage of existing revenue retained including expansions.",
        target: 100,
        weight: 0.20,
        unit: "percentage",
        aggregation: "latest",
        inputHint: "e.g. 103 (for 103%)",
      },
      {
        key: "AM2",
        label: "Upselling Revenue",
        description: "Total upsell/expansion revenue added this quarter.",
        target: 325_000,
        weight: 0.20,
        unit: "currency",
        aggregation: "sum",
        inputHint: "e.g. 80000",
      },
      {
        key: "AM3",
        label: "Collection On Time",
        description: "Percentage of invoices collected by their due date.",
        target: 90,
        weight: 0.20,
        unit: "percentage",
        aggregation: "average",
        inputHint: "e.g. 87 (for 87%)",
      },
      {
        key: "AM4",
        label: "Client Satisfaction Score",
        description: "Average CSAT/NPS score from client surveys this quarter.",
        target: 80,
        weight: 0.10,
        unit: "percentage",
        aggregation: "latest",
        inputHint: "e.g. 85 (for 85 score)",
      },
      {
        key: "AM5",
        label: "Client Engagement Rate",
        description: "Percentage of clients actively engaged (QBRs, check-ins done).",
        target: 100,
        weight: 0.06,
        unit: "percentage",
        aggregation: "latest",
        inputHint: "e.g. 90",
      },
      {
        key: "AM6",
        label: "Client Visits Completed",
        description: "Percentage of planned client site visits completed.",
        target: 100,
        weight: 0.06,
        unit: "percentage",
        aggregation: "average",
        inputHint: "e.g. 75",
      },
      {
        key: "AM7",
        label: "Account Stability Score",
        description: "Percentage of accounts classified as stable (no churn risk).",
        target: 100,
        weight: 0.06,
        unit: "percentage",
        aggregation: "latest",
        inputHint: "e.g. 95",
      },
      {
        key: "AM8",
        label: "Payment Terms Compliance",
        description: "Percentage of clients paying within agreed payment terms.",
        target: 100,
        weight: 0.06,
        unit: "percentage",
        aggregation: "average",
        inputHint: "e.g. 88",
      },
      {
        key: "AM9",
        label: "Client Audit Score",
        description: "Compliance score from internal client account audits.",
        target: 100,
        weight: 0.06,
        unit: "percentage",
        aggregation: "latest",
        inputHint: "e.g. 92",
      },
    ],
  },
  {
    id: "HR Operations",
    label: "HR Operations Guild",
    emoji: "🛡️",
    kpis: [
      {
        key: "HR1",
        label: "Existing Employee Retention",
        description: "Percentage of existing employees retained this quarter.",
        target: 90,
        weight: 0.30,
        unit: "percentage",
        aggregation: "average",
        inputHint: "e.g. 92 (for 92%)",
      },
      {
        key: "HR2",
        label: "New Employee Retention",
        description: "Percentage of new hires still employed after 90 days.",
        target: 90,
        weight: 0.15,
        unit: "percentage",
        aggregation: "average",
        inputHint: "e.g. 88",
      },
      {
        key: "HR3",
        label: "Resignation Notification SLA",
        description: "Percentage of resignations handled within required notice period.",
        target: 100,
        weight: 0.10,
        unit: "percentage",
        aggregation: "average",
        inputHint: "e.g. 100",
      },
      {
        key: "HR4",
        label: "Leadership Retention",
        description: "Percentage of leadership positions retained (target: 3/3 = 100%).",
        target: 100,
        weight: 0.10,
        unit: "percentage",
        aggregation: "latest",
        inputHint: "e.g. 100 (3/3 retained)",
      },
      {
        key: "HR5",
        label: "Timesheet Submission to Finance",
        description: "Percentage of timesheets submitted on time to Finance.",
        target: 100,
        weight: 0.10,
        unit: "percentage",
        aggregation: "average",
        inputHint: "e.g. 95",
      },
      {
        key: "HR6",
        label: "Employee Survey Score",
        description: "Score from quarterly employee engagement/satisfaction survey.",
        target: 100,
        weight: 0.125,
        unit: "percentage",
        aggregation: "latest",
        inputHint: "e.g. 80 (for 80/100)",
      },
      {
        key: "HR7",
        label: "Internal HR Audit Score",
        description: "Score achieved in the quarterly internal HR compliance audit.",
        target: 100,
        weight: 0.125,
        unit: "percentage",
        aggregation: "latest",
        inputHint: "e.g. 90",
      },
    ],
  },
];

// Build a lookup map: guildId → GuildConfig
export const GUILD_MAP: Record<string, GuildConfig> = Object.fromEntries(
  GUILD_CONFIGS.map(g => [g.id, g])
);

// ─── Quarter Helpers ──────────────────────────────────────────────────────────

/** Returns the quarter number (1-4) for a calendar month (1-12). */
export function getQuarter(month: number): number {
  return Math.ceil(month / 3);
}

/** Returns the three month numbers that belong to a given quarter. */
export function getQuarterMonths(quarter: number): [number, number, number] {
  const start = (quarter - 1) * 3 + 1;
  return [start, start + 1, start + 2];
}

/** Returns the current quarter based on today's date. */
export function currentQuarter(): { year: number; quarter: number } {
  const now = new Date();
  return { year: now.getFullYear(), quarter: getQuarter(now.getMonth() + 1) };
}

// ─── Core Math ───────────────────────────────────────────────────────────────

/**
 * Calculate the raw KPI score ratio, capped at MAX_SCORE_RATIO (1.5).
 * Returns 0 if target is 0 or actual has no data.
 */
export function calcScore(actual: number, target: number): number {
  if (target <= 0 || actual < 0) return 0;
  return Math.min(actual / target, MAX_SCORE_RATIO);
}

/**
 * Aggregate monthly values for a single KPI according to its aggregation rule,
 * considering only the months that belong to the given quarter.
 */
export function aggregateQtd(
  entries: Array<{ month: number; actual_value: number }>,
  quarter: number,
  aggregation: KpiAggregation
): { value: number; hasData: boolean } {
  const qMonths = getQuarterMonths(quarter);
  const relevant = entries.filter(e => (qMonths as number[]).includes(e.month));

  if (relevant.length === 0) return { value: 0, hasData: false };

  if (aggregation === "sum") {
    return { value: relevant.reduce((s, e) => s + e.actual_value, 0), hasData: true };
  }

  if (aggregation === "average") {
    const nonZero = relevant.filter(e => e.actual_value > 0);
    if (nonZero.length === 0) return { value: 0, hasData: false };
    return {
      value: nonZero.reduce((s, e) => s + e.actual_value, 0) / nonZero.length,
      hasData: true,
    };
  }

  // "latest" — pick the entry with the highest month number
  const sorted = [...relevant].sort((a, b) => b.month - a.month);
  return { value: sorted[0].actual_value, hasData: sorted[0].actual_value > 0 };
}

// ─── Guild Score Calculation ─────────────────────────────────────────────────

/**
 * Compute full guild score for a given quarter.
 *
 * @param guildId   - must match GuildConfig.id exactly
 * @param entries   - all kpi_entries rows for this guild+year+quarter fetched from DB
 *                    (grouped by kpi_key)
 * @param quarter   - quarter number 1-4
 */
export function calculateGuildScore(
  guildId: string,
  entries: Record<string, Array<{ month: number; actual_value: number }>>,
  quarter: number
): GuildScore {
  const guild = GUILD_MAP[guildId];
  if (!guild) throw new Error(`Unknown guild: ${guildId}`);

  const kpis: KpiResult[] = guild.kpis.map(config => {
    const kpiEntries = entries[config.key] ?? [];
    const { value: actual, hasData } = aggregateQtd(kpiEntries, quarter, config.aggregation);
    const score = hasData ? calcScore(actual, config.target) : 0;
    const weightedScore = score * config.weight;

    return {
      config,
      actual,
      score,
      weightedScore,
      progressPct: score * 100,
      hasData,
    };
  });

  const totalWeightedScore = kpis.reduce((s, k) => s + k.weightedScore, 0);

  return {
    guildId,
    totalWeightedScore,
    bossHealthPct: totalWeightedScore * 100,
    kpis,
  };
}

// ─── Formatting Helpers ───────────────────────────────────────────────────────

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

/**
 * Return a human-readable label for a quarter.
 * e.g. { year: 2026, quarter: 1 } → "Q1 2026"
 */
export function quarterLabel(year: number, quarter: number): string {
  return `Q${quarter} ${year}`;
}

/**
 * Determine the rarity/color tier for a boss health percentage.
 * Used to theme the health bar.
 */
export function getBossHealthTier(pct: number): {
  label: string;
  color: string;
  glow: string;
} {
  if (pct >= 120) return { label: "LEGENDARY", color: "#fcd34d", glow: "#fcd34d66" };
  if (pct >= 90)  return { label: "DOMINATING", color: "#86efac", glow: "#22c55e44" };
  if (pct >= 70)  return { label: "ON TRACK",   color: "#60a5fa", glow: "#3b82f633" };
  if (pct >= 50)  return { label: "AT RISK",    color: "#fb923c", glow: "#f9731622" };
  return               { label: "CRITICAL",    color: "#f87171", glow: "#ef444422" };
}

// ─── Weight Validation ────────────────────────────────────────────────────────

/** Sanity-check that weights in every guild sum to ~1.0 (tolerates float rounding). */
export function validateGuildWeights(): void {
  for (const guild of GUILD_CONFIGS) {
    const sum = guild.kpis.reduce((s, k) => s + k.weight, 0);
    if (Math.abs(sum - 1.0) > 0.001) {
      throw new Error(
        `Guild "${guild.id}" weights sum to ${sum.toFixed(4)}, expected 1.0`
      );
    }
  }
}
