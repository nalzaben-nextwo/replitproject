import React, { useState } from "react";
import { cn } from "@/lib/utils";

type PolicyTab = "hr" | "sales" | "am";

const HR_POLICY = {
  id: "POL-HR-001",
  title: "HR Operations Policy & Procedures",
  version: "1.0",
  date: "February 2026",
  owner: "HR Manager",
  sections: [
    {
      title: "1. Purpose",
      content: "This policy defines the standards, processes, and KPI framework for the Nextwo HR Operations function. It establishes a structured approach to workforce management, ensuring workforce continuity, compliance discipline, and operational excellence."
    },
    {
      title: "2. Scope",
      content: "Applies to all HR Operations staff including HR Manager, HR Business Partners, and HR Operations Coordinators. Covers the full employee lifecycle from onboarding through separation."
    },
    {
      title: "3. HR KPI Framework — 7 Core KPIs",
      subsections: [
        {
          heading: "HR1 — Existing Employee Retention (30% weight)",
          body: "Measures retained employees from the opening annual cohort after excluding approved non-HR exits (project completion, for-cause cases). Quarterly targets: Q1≥97%, Q2≥95%, Q3≥92%, Q4≥90%. Formula: (Cohort − Exclusions − Voluntary Resignations) / (Cohort − Exclusions)."
        },
        {
          heading: "HR2 — New Employee Retention After Probation (15% weight)",
          body: "Measures how many employees who passed probation remain employed. N/A in Q1. Quarterly targets: Q2≥95%, Q3≥92%, Q4≥90%. Formula: (Passed Probation − Left After Probation) / Passed Probation."
        },
        {
          heading: "HR3 — Resignation Notification SLA (10% weight)",
          body: "Measures percentage of resignations notified to HRBP within 2 hours. If zero resignations in a period, the KPI is treated as fully compliant. Target: 100%."
        },
        {
          heading: "HR4 — Leadership Retention (10% weight)",
          body: "Measures whether identified critical leaders remain employed at quarter end. Target: 100% retention. Formula: Leaders Retained / Total Leadership Count."
        },
        {
          heading: "HR5 — Timesheet Submission to Finance (10% weight)",
          body: "Combines on-time submission (70% weight) and error-free submission (30% weight). Monthly input aggregated to quarterly score. Formula: (Submitted by 3rd / Due) × 0.7 + (Submitted without Errors / Due) × 0.3. Target: 100%."
        },
        {
          heading: "HR6 — Employee Engagement Survey Execution (10% weight)",
          body: "Relevant only in Q2 (H1 survey) and Q4 (H2 survey). Composite score: Deployed × 0.4 + min(Response Rate / 70%, 1.0) × 0.4 + Action Plan × 0.2. Target: ≥70% response rate, timely execution, action plan submitted."
        },
        {
          heading: "HR7 — HR Process Documentation & Audit Compliance (15% weight)",
          body: "Q1: (Documented/5) × 0.6 + Closure Rate × 0.4. Q2–Q3: (Documented/9) × 0.6 + Closure Rate × 0.4. Q4: (Documented/9) × 0.4 + Audit Rating × 0.3 + Closure Rate × 0.3. Audit ratings: Effective=1.0, Satisfactory=0.7, Needs Improvement=0.3."
        },
      ]
    },
    {
      title: "4. Scoring Methodology",
      content: "Each KPI is scored as a percentage of target achieved. Scores above target go above 100% (capped at 150% to reward overachievement without distortion). The overall HR score is the weighted average of all KPI scores. Quarters or KPIs with no data are treated as N/A and excluded from the weighted average."
    },
    {
      title: "5. KPI Design Notes",
      content: "Some KPIs are not valid in every quarter — use N/A instead of forcing a zero. If the denominator is zero and the business rule implies full compliance, score as compliant (1.0). Retention KPIs require exclusion logic — all exclusions must be formally documented and approved by the HR Director."
    },
    {
      title: "6. Data Entry & Governance",
      content: "KPI data must be entered by the 5th working day following each quarter close. Data entry is restricted to HR Managers and Administrators. All entries are timestamped and cannot be changed after the 10th working day without written approval."
    },
  ]
};

const SALES_POLICY = {
  id: "POL-SALES-001",
  title: "Sales Policy and Procedures",
  version: "1.0",
  date: "February 2026",
  owner: "Chief Commercial Officer (CCO)",
  sections: [
    {
      title: "1. Purpose and Scope",
      content: "Defines the standards, processes, and responsibilities for the Nextwo Sales organization. Covers the customer lifecycle from Lead Generation up to Contract Signature and Purchase Order (PO) Issuance. Responsibility transfers to Account Management immediately upon deal close."
    },
    {
      title: "2. Organizational Hierarchy",
      content: "CCO → Sales Manager → Sales Representative(s). The CCO holds strategic oversight and final contract approval. Sales Managers own pipeline management and target accountability. Sales Representatives own full-cycle sales execution."
    },
    {
      title: "3. Pricing Authority Matrix",
      subsections: [
        { heading: "≥18% Margin", body: "Sales Representative standard authority. No additional approval required." },
        { heading: "13–18% Margin", body: "Requires written approval from the Chief Commercial Officer (CCO)." },
        { heading: "10–13% Margin", body: "Requires written approval from the Chief Executive Officer (CEO)." },
        { heading: "Below 10% Margin", body: "Requires formal Board of Directors resolution." },
        { heading: "Price Adjustments", body: "Any adjustment to the initial offer price (discount or increase) requires written CCO approval before client communication — even if the final margin remains within standard authority. This is documented in CRM." },
      ]
    },
    {
      title: "4. Sales Pipeline Stages",
      subsections: [
        { heading: "Stage 1 — Lead (10%)", body: "Initial contact, interest expressed. Exit: meeting scheduled." },
        { heading: "Stage 2 — Qualified (25%)", body: "Client needs confirmed, budget identified. Exit: qualification criteria met." },
        { heading: "Stage 3 — Pilot (40%)", body: "Optional trial engagement to prove value. Exit: Pilot success confirmed." },
        { heading: "Stage 4 — Proposal (50%)", body: "Formal proposal developed and sent. Exit: pricing approved, proposal sent." },
        { heading: "Stage 5 — Negotiation (75%)", body: "Terms being discussed. Exit: agreement on terms." },
        { heading: "Stage 6 — Won (100%)", body: "Contract signed, PO issued. Owner: CCO." },
        { heading: "Stage 7 — Handoff", body: "Transfer to Account Management. Handoff meeting completed; dossier submitted." },
      ]
    },
    {
      title: "5. Sales KPI Framework — 5 KPIs",
      subsections: [
        { heading: "S1 — New Sales Revenue ACV (30%)", body: "Annualized Contract Value of new business signed. Annual target: 750,000 JOD. Quarterly split: Q1=0, Q2=112,500, Q3=262,500, Q4=375,000 JOD." },
        { heading: "S2 — New Logos Acquired (20%)", body: "Unique new client organizations signed. Annual target: 6 logos (2 Fintech, 2 Enterprise, 2 Semi-Gov). Quarterly: Q1=0, Q2=1, Q3=3 cumulative, Q4=6 cumulative." },
        { heading: "S3 — Average Deal Margin (10%)", body: "Average gross margin of signed deals. Target: ≥15%. Deals below 13% require MD approval." },
        { heading: "S4 — T2 Qualified Meetings (20%)", body: "Qualified prospect meetings sourced through T2 partner. Target: 6/month from March (10 active months = 60 annual). Q1 target: 6 (March only). Q2–Q4: 18 per quarter. Only CRM-documented meetings count." },
        { heading: "S5 — Pipeline Health (20%)", body: "Composite: (a) Coverage ratio ≥3x remaining annual target, (b) 15+ active qualified opportunities, (c) ≥20% conversion rate. Opportunities inactive 60+ days are excluded. In Q1, conversion rate sub-score is excluded." },
      ]
    },
    {
      title: "6. 60-Day Support Window",
      content: "Following handoff, Sales Representatives transition to a supportive role for 60 days. They may assist the Account Manager with client context, stakeholder navigation, and verbal commitment clarification. They are not responsible for delivery, onboarding, or client relationship management."
    },
  ]
};

const AM_POLICY = {
  id: "POL-AM-001",
  title: "Account Management Policy & Procedures",
  version: "1.0",
  date: "01/03/2026",
  owner: "Chief Commercial Officer (CCO)",
  sections: [
    {
      title: "1. Purpose",
      content: "Establishes the rules governing post-sales operations and the step-by-step methods for executing client success activities. Primary goal: maximize client lifetime value through strategic partnership, operational excellence, and sustainable growth."
    },
    {
      title: "2. Organizational Hierarchy",
      content: "CCO → Key Account Director (KAD) → Key Account Manager (KAM). The KAM is the single point of accountability for the client relationship. They are responsible for orchestration and governance — not direct operational execution."
    },
    {
      title: "3. Communication Protocol (Green/Red Path)",
      subsections: [
        { heading: "Green Path — Allowed Direct Communication", body: "Finance (reports, invoices, reminders), HRBP/Recruitment (job requests, hiring, salary negotiations), HR (attendance, probation, vacation), IT Support (device specs, security). AM must always be CC'd on Green Path communications." },
        { heading: "Red Path — Restricted (Must Go Via AM)", body: "Finance (discounts, new offers, upselling, quotations), HR (employee benefits disputes, contract details, warnings, resignations), HRBP/Recruitment (replacements, price negotiations, upselling). Any topic affecting contractual or financial status is automatically a Red Flag." },
      ]
    },
    {
      title: "4. The 6 Pillars of Account Management",
      subsections: [
        { heading: "Pillar 1 — Client Satisfaction (NPS & Health)", body: "Monthly KAM check-in, bi-annual NPS survey, quarterly stakeholder mapping update." },
        { heading: "Pillar 2 — Quality of Delivery (Service Excellence)", body: "Weekly SLA monitoring, 24-hour escalation of technical blockers, 4-hour client communication on major outages. SLA review cadence: monthly (stable), bi-weekly (onboarding), weekly (at-risk)." },
        { heading: "Pillar 3 — Retention (Contract & Resource Stability)", body: "Annual stay interviews, resource stability reviews, immediate flagging of burnout risks. Replacement SLA: 21–30 days. Client retention excludes exits from contract completion, scope expiration, or client budget cuts (if formally documented)." },
        { heading: "Pillar 4 — Renewal & Upselling (Growth)", body: "KAM commission period for renewal/upsell begins upon successful handoff. Annual upsell target: 1.3M JOD (325K/quarter). 90-day resource forecast required from KAM to Recruitment." },
        { heading: "Pillar 5 — Quarterly Business Review (QBR)", body: "Strategic Tier-1 clients: mandatory quarterly QBR. Growth Tier-2 clients: bi-annual QBR. QBR focuses on ROI and future roadmap." },
        { heading: "Pillar 6 — Financial Stewardship & Revenue Realization", body: "Collection On Time target: ≥90% of invoices within contractual terms. Payment terms improvement target: 4 clients moved from >30 days to ≤30 days annually." },
      ]
    },
    {
      title: "5. AM KPI Framework — 9 KPIs",
      subsections: [
        { heading: "AM1 — Net Revenue Retention (20%)", body: "Current MRR / Baseline MRR. Target: ≥100%. Measures zero client revenue loss." },
        { heading: "AM2 — Upselling Revenue (20%)", body: "New revenue from existing clients. Annual target: 1.3M JOD (325K/quarter)." },
        { heading: "AM3 — Collection On Time (20%)", body: "Invoices collected within contractual payment terms / Total invoices due. Target: ≥90%." },
        { heading: "AM4 — Client Satisfaction (10%)", body: "Multi-stakeholder satisfaction surveys. KPI scored on % of clients meeting target, not overall average. Target: ≥80% of clients." },
        { heading: "AM5 — Client Engagement (8%)", body: "1 monthly visit + 1 QBR/quarter = 12 touchpoints per client per year. Target: 12/client/year." },
        { heading: "AM6 — Client Visits to Nextwo (5%)", body: "Strategic clients visiting Nextwo premises for workshops/reviews. Annual target: ≥6." },
        { heading: "AM7 — Stability & Engagement (7%)", body: "Client-side employee issues resolved within 5 business days. Target: ≥95%." },
        { heading: "AM8 — Payment Terms Improvement (5%)", body: "Clients moved from >30 day terms to ≤30 days. Annual target: 4 clients." },
        { heading: "AM9 — Audit Compliance (5%)", body: "Achieve 'Effective' internal audit rating AND close ≥90% of Critical/High findings on time." },
      ]
    },
    {
      title: "6. At-Risk Account Escalation",
      content: "An account is classified At-Risk when: NPS score drops below threshold, a key resource resigns, SLA is missed two or more consecutive periods, or payment is overdue by 30+ days. KAD must be notified within 24 hours. A written recovery plan is required within 5 business days."
    },
  ]
};

type PolicyData = typeof HR_POLICY;

function PolicyViewer({ policy }: { policy: PolicyData }) {
  return (
    <div className="space-y-5">
      {/* Document header */}
      <div className="roblox-card px-6 py-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h2 className="font-black text-xl text-foreground">{policy.title}</h2>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-muted-foreground">
            <span>📄 {policy.id}</span>
            <span>📅 Effective: {policy.date}</span>
            <span>👤 Owner: {policy.owner}</span>
            <span>🔖 Version {policy.version}</span>
          </div>
        </div>
        <span className="text-[10px] font-black px-3 py-1.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 self-start">
          INTERNAL — CONFIDENTIAL
        </span>
      </div>

      {/* Sections */}
      {policy.sections.map((sec, i) => (
        <div key={i} className="roblox-card overflow-hidden">
          <div className="px-5 py-3 border-b border-border bg-white/[0.02]">
            <h3 className="font-black text-sm text-foreground">{sec.title}</h3>
          </div>
          <div className="px-5 py-4 space-y-3">
            {"content" in sec && sec.content && (
              <p className="text-sm text-muted-foreground leading-relaxed">{sec.content}</p>
            )}
            {"subsections" in sec && sec.subsections && (
              <div className="space-y-3">
                {sec.subsections.map((sub, j) => (
                  <div key={j} className="flex gap-3">
                    <div className="w-1.5 flex-shrink-0 rounded-full bg-primary/30 mt-1.5" />
                    <div>
                      <p className="text-xs font-black text-foreground mb-0.5">{sub.heading}</p>
                      <p className="text-sm text-muted-foreground leading-relaxed">{sub.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function PoliciesPage() {
  const [tab, setTab] = useState<PolicyTab>("hr");

  const tabs: { id: PolicyTab; label: string; emoji: string }[] = [
    { id: "hr",    label: "HR Policy",              emoji: "🛡️" },
    { id: "sales", label: "Sales Policy",            emoji: "💼" },
    { id: "am",    label: "Account Management",      emoji: "🤝" },
  ];

  const policyMap: Record<PolicyTab, PolicyData> = {
    hr:    HR_POLICY,
    sales: SALES_POLICY,
    am:    AM_POLICY,
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div>
        <h1 className="font-display text-3xl text-foreground">
          <span className="text-primary">Policy</span> & Procedures
        </h1>
        <p className="text-muted-foreground text-sm mt-1">Official Nextwo internal documents — Internal Confidential</p>
      </div>

      {/* Tab strip */}
      <div className="flex gap-1 p-1 bg-card border border-border rounded-2xl w-fit">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all",
              tab === t.id
                ? "bg-primary/20 text-primary border border-primary/30"
                : "text-muted-foreground hover:text-foreground hover:bg-white/[0.04]"
            )}
          >
            <span>{t.emoji}</span>
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <PolicyViewer policy={policyMap[tab]} />
    </div>
  );
}
