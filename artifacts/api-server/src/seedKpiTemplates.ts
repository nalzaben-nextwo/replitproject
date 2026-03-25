import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

interface KpiSeed {
  department: string;
  role: string;
  task_area: string;
  kpi_name: string;
  description: string;
  measurement_method: string;
  target: string;
  frequency: string;
  weight: number;
}

const SENIOR_HR_KPIS: KpiSeed[] = [
  { department: "HR", role: "Senior HR", task_area: "Recruitment & Talent Acquisition", kpi_name: "Time-to-Fill", description: "Average number of days to fill an open position", measurement_method: "Track from job requisition opening to offer acceptance", target: "≤30 days", frequency: "Monthly", weight: 8 },
  { department: "HR", role: "Senior HR", task_area: "Recruitment & Talent Acquisition", kpi_name: "Offer Acceptance Rate", description: "Percentage of job offers accepted by candidates", measurement_method: "Offers accepted / Offers made × 100", target: "≥85%", frequency: "Monthly", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Recruitment & Talent Acquisition", kpi_name: "Quality of Hire", description: "Performance rating of new hires in first 90 days", measurement_method: "Average 90-day performance score of new hires", target: "≥3.5/5", frequency: "Quarterly", weight: 8 },
  { department: "HR", role: "Senior HR", task_area: "Recruitment & Talent Acquisition", kpi_name: "Cost per Hire", description: "Total recruitment cost divided by number of hires", measurement_method: "Sum of all recruitment costs / Number of hires", target: "≤AED 5,000", frequency: "Quarterly", weight: 6 },
  { department: "HR", role: "Senior HR", task_area: "Recruitment & Talent Acquisition", kpi_name: "Source of Hire Diversity", description: "Percentage of hires from diverse talent pipelines", measurement_method: "Diverse hires / Total hires × 100", target: "≥30%", frequency: "Quarterly", weight: 5 },
  { department: "HR", role: "Senior HR", task_area: "Performance Management", kpi_name: "Performance Review Completion Rate", description: "% of employees who completed their quarterly/annual review", measurement_method: "Completed reviews / Total employees × 100", target: "≥95%", frequency: "Quarterly", weight: 8 },
  { department: "HR", role: "Senior HR", task_area: "Performance Management", kpi_name: "KPI Achievement Rate", description: "% of employees who achieved ≥80% of their KPI targets", measurement_method: "Employees meeting KPIs / Total employees × 100", target: "≥75%", frequency: "Monthly", weight: 8 },
  { department: "HR", role: "Senior HR", task_area: "Performance Management", kpi_name: "PIP Effectiveness Rate", description: "% of Performance Improvement Plan employees returning to satisfactory performance", measurement_method: "Successful PIPs / Total PIPs × 100", target: "≥70%", frequency: "Quarterly", weight: 6 },
  { department: "HR", role: "Senior HR", task_area: "Performance Management", kpi_name: "360-Degree Feedback Participation", description: "% of employees who participated in 360 feedback cycle", measurement_method: "Participants / Total eligible × 100", target: "≥90%", frequency: "Annually", weight: 5 },
  { department: "HR", role: "Senior HR", task_area: "Performance Management", kpi_name: "Goal Alignment Score", description: "% of employee goals aligned to department and company OKRs", measurement_method: "Aligned goals / Total goals × 100", target: "≥85%", frequency: "Quarterly", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Learning & Development", kpi_name: "Training Completion Rate", description: "% of employees who completed mandatory training programs", measurement_method: "Completed / Total enrolled × 100", target: "≥90%", frequency: "Monthly", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Learning & Development", kpi_name: "L&D Return on Investment", description: "Return on investment for training programs", measurement_method: "(Post-training performance improvement / Training cost) × 100", target: "≥150%", frequency: "Quarterly", weight: 6 },
  { department: "HR", role: "Senior HR", task_area: "Learning & Development", kpi_name: "Internal Promotion Rate", description: "% of open positions filled by internal candidates", measurement_method: "Internal fills / Total open positions × 100", target: "≥40%", frequency: "Quarterly", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Learning & Development", kpi_name: "Training Satisfaction Score", description: "Average employee satisfaction rating for training programs", measurement_method: "Sum of ratings / Total rated", target: "≥4/5", frequency: "Quarterly", weight: 5 },
  { department: "HR", role: "Senior HR", task_area: "Employee Relations", kpi_name: "Employee Satisfaction Score", description: "Average score from employee satisfaction surveys", measurement_method: "Sum of scores / Total respondents", target: "≥4/5", frequency: "Quarterly", weight: 8 },
  { department: "HR", role: "Senior HR", task_area: "Employee Relations", kpi_name: "Grievance Resolution Time", description: "Average days to fully resolve employee grievances", measurement_method: "Sum of resolution days / Number of grievances", target: "≤5 days", frequency: "Monthly", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Employee Relations", kpi_name: "Disciplinary Case Rate", description: "Number of formal disciplinary cases per 100 employees", measurement_method: "Cases / Headcount × 100", target: "≤2%", frequency: "Monthly", weight: 6 },
  { department: "HR", role: "Senior HR", task_area: "Employee Relations", kpi_name: "Manager Effectiveness Score", description: "Average upward feedback score for managers from their teams", measurement_method: "Sum of scores / Total rated", target: "≥3.8/5", frequency: "Semi-Annual", weight: 5 },
  { department: "HR", role: "Senior HR", task_area: "Compliance & Policy", kpi_name: "HR Policy Compliance Rate", description: "% of employees compliant with all current HR policies", measurement_method: "Compliant / Total × 100", target: "≥98%", frequency: "Monthly", weight: 8 },
  { department: "HR", role: "Senior HR", task_area: "Compliance & Policy", kpi_name: "Labour Law Compliance Score", description: "% of HR processes compliant with local labour law requirements", measurement_method: "Compliant processes / Total processes × 100", target: "100%", frequency: "Quarterly", weight: 9 },
  { department: "HR", role: "Senior HR", task_area: "Compliance & Policy", kpi_name: "Data Privacy Compliance Rate", description: "% of HR data handling practices compliant with data protection laws", measurement_method: "Compliant instances / Total × 100", target: "100%", frequency: "Quarterly", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Compliance & Policy", kpi_name: "Audit Finding Rate", description: "Number of HR compliance findings raised per audit cycle", measurement_method: "Count of audit findings", target: "≤2 per audit", frequency: "Annually", weight: 6 },
  { department: "HR", role: "Senior HR", task_area: "Strategic HR", kpi_name: "HR Strategy Alignment Score", description: "% of HR initiatives aligned to the overall business strategy", measurement_method: "Aligned initiatives / Total × 100", target: "≥90%", frequency: "Quarterly", weight: 8 },
  { department: "HR", role: "Senior HR", task_area: "Strategic HR", kpi_name: "Headcount Plan Accuracy", description: "% accuracy of headcount forecast versus actual headcount", measurement_method: "1 - (|Forecast - Actual| / Forecast) × 100", target: "≥90%", frequency: "Quarterly", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Strategic HR", kpi_name: "HR Budget Utilization Rate", description: "% of HR budget effectively utilized within the period", measurement_method: "Actual spend / Budget × 100", target: "90–105%", frequency: "Monthly", weight: 6 },
  { department: "HR", role: "Senior HR", task_area: "Strategic HR", kpi_name: "Stakeholder Satisfaction with HR", description: "Average satisfaction score from business leaders on HR support", measurement_method: "Survey score / Max score × 100", target: "≥4/5", frequency: "Quarterly", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Retention & Engagement", kpi_name: "Employee Retention Rate", description: "% of employees who remained employed over a 12-month period", measurement_method: "(Employees at period end / Start headcount) × 100", target: "≥85%", frequency: "Monthly", weight: 9 },
  { department: "HR", role: "Senior HR", task_area: "Retention & Engagement", kpi_name: "Voluntary Turnover Rate", description: "% of employees who voluntarily left the organisation", measurement_method: "Voluntary exits / Average headcount × 100", target: "≤10%", frequency: "Monthly", weight: 8 },
  { department: "HR", role: "Senior HR", task_area: "Retention & Engagement", kpi_name: "Employee Engagement Score", description: "Average score from quarterly engagement pulse surveys", measurement_method: "Score / Max score × 100", target: "≥75%", frequency: "Quarterly", weight: 8 },
  { department: "HR", role: "Senior HR", task_area: "Retention & Engagement", kpi_name: "eNPS (Employee Net Promoter Score)", description: "Likelihood of employees recommending the company as a great workplace", measurement_method: "% Promoters minus % Detractors", target: "≥30", frequency: "Quarterly", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Workforce Planning", kpi_name: "Span of Control Ratio", description: "Average number of direct reports per manager", measurement_method: "Total employees / Total managers", target: "5–8 direct reports", frequency: "Quarterly", weight: 5 },
  { department: "HR", role: "Senior HR", task_area: "Workforce Planning", kpi_name: "Succession Coverage Rate", description: "% of critical roles that have at least one identified internal successor", measurement_method: "Roles with successor / Critical roles × 100", target: "≥80%", frequency: "Semi-Annual", weight: 7 },
  { department: "HR", role: "Senior HR", task_area: "Workforce Planning", kpi_name: "Vacancy Rate", description: "% of total approved positions that are currently unfilled", measurement_method: "Open positions / Total approved positions × 100", target: "≤5%", frequency: "Monthly", weight: 6 },
];

const MID_HR_KPIS: KpiSeed[] = [
  { department: "HR", role: "Mid HR", task_area: "Onboarding", kpi_name: "Onboarding Completion Rate", description: "% of new hires who completed the full onboarding checklist within 30 days", measurement_method: "Completed / Total new hires × 100", target: "≥95%", frequency: "Monthly", weight: 8 },
  { department: "HR", role: "Mid HR", task_area: "Onboarding", kpi_name: "Time-to-Productivity", description: "Average days for a new hire to reach full productivity milestone", measurement_method: "Track from start date to productivity milestone", target: "≤60 days", frequency: "Monthly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "Onboarding", kpi_name: "New Hire 30-Day Satisfaction Score", description: "Average satisfaction rating from new hires at their 30-day check-in", measurement_method: "Average survey score", target: "≥4/5", frequency: "Monthly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "Onboarding", kpi_name: "Onboarding Document Accuracy Rate", description: "% of onboarding documents correctly filed and fully complete", measurement_method: "Accurate / Total × 100", target: "≥98%", frequency: "Monthly", weight: 6 },
  { department: "HR", role: "Mid HR", task_area: "HR Administration", kpi_name: "HR Record Accuracy Rate", description: "% of employee records that are accurate and up-to-date in the system", measurement_method: "Accurate records / Total × 100", target: "≥99%", frequency: "Monthly", weight: 8 },
  { department: "HR", role: "Mid HR", task_area: "HR Administration", kpi_name: "Document Processing Time", description: "Average days to process and file HR documents upon receipt", measurement_method: "Sum of processing days / Total documents", target: "≤2 days", frequency: "Monthly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "HR Administration", kpi_name: "Leave Request Processing Time", description: "Average hours to acknowledge and process employee leave requests", measurement_method: "Sum of processing hours / Total requests", target: "≤4 hours", frequency: "Weekly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "HR Administration", kpi_name: "Contract Renewal Timeliness", description: "% of employment contracts renewed on or before their expiry date", measurement_method: "On-time renewals / Due renewals × 100", target: "100%", frequency: "Monthly", weight: 8 },
  { department: "HR", role: "Mid HR", task_area: "Payroll & Benefits", kpi_name: "Payroll Accuracy Rate", description: "% of payroll transactions processed without errors", measurement_method: "Correct payroll entries / Total entries × 100", target: "≥99.5%", frequency: "Monthly", weight: 9 },
  { department: "HR", role: "Mid HR", task_area: "Payroll & Benefits", kpi_name: "Benefits Enrollment Rate", description: "% of eligible employees who have enrolled in company benefits", measurement_method: "Enrolled / Eligible × 100", target: "≥95%", frequency: "Quarterly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "Payroll & Benefits", kpi_name: "Payroll Processing Time", description: "Number of days from payroll close to successful payment execution", measurement_method: "Count of days from close to payment", target: "≤2 days", frequency: "Monthly", weight: 8 },
  { department: "HR", role: "Mid HR", task_area: "Payroll & Benefits", kpi_name: "Benefits Query Resolution Time", description: "Average hours to resolve employee queries related to benefits", measurement_method: "Sum of resolution hours / Total queries", target: "≤24 hours", frequency: "Monthly", weight: 6 },
  { department: "HR", role: "Mid HR", task_area: "HRIS & Reporting", kpi_name: "HRIS Data Completeness Rate", description: "% of employee profiles with 100% data completeness in the HRIS", measurement_method: "Complete profiles / Total × 100", target: "≥95%", frequency: "Monthly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "HRIS & Reporting", kpi_name: "HR Report Delivery Accuracy", description: "% of scheduled HR reports delivered on time and without errors", measurement_method: "On-time accurate / Total scheduled × 100", target: "≥98%", frequency: "Monthly", weight: 6 },
  { department: "HR", role: "Mid HR", task_area: "HRIS & Reporting", kpi_name: "System Update Turnaround", description: "Average hours to update the HRIS following an HR event (hire, exit, transfer)", measurement_method: "Sum of hours / Total update events", target: "≤24 hours", frequency: "Weekly", weight: 5 },
  { department: "HR", role: "Mid HR", task_area: "Employee Support", kpi_name: "HR Query Response Time", description: "Average hours to send a first response to employee HR queries", measurement_method: "Sum of first-response hours / Total queries", target: "≤4 hours", frequency: "Weekly", weight: 8 },
  { department: "HR", role: "Mid HR", task_area: "Employee Support", kpi_name: "HR Query Resolution Rate", description: "% of employee HR queries fully resolved within the agreed SLA", measurement_method: "Resolved within SLA / Total × 100", target: "≥90%", frequency: "Monthly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "Employee Support", kpi_name: "Helpdesk Satisfaction Score", description: "Average satisfaction rating from employees after HR interaction", measurement_method: "Sum of ratings / Total rated", target: "≥4/5", frequency: "Monthly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "Employee Support", kpi_name: "Escalation Rate", description: "% of HR queries escalated to Senior HR due to complexity", measurement_method: "Escalated / Total × 100", target: "≤10%", frequency: "Monthly", weight: 6 },
  { department: "HR", role: "Mid HR", task_area: "Compliance Support", kpi_name: "Employee File Compliance Rate", description: "% of employee files containing all required legal and HR documents", measurement_method: "Compliant / Total × 100", target: "100%", frequency: "Monthly", weight: 8 },
  { department: "HR", role: "Mid HR", task_area: "Compliance Support", kpi_name: "Visa & Work Permit Renewal Rate", description: "% of expiring visas and permits renewed at least 30 days before expiry", measurement_method: "On-time renewals / Total expiring × 100", target: "100%", frequency: "Monthly", weight: 9 },
  { department: "HR", role: "Mid HR", task_area: "Compliance Support", kpi_name: "Mandatory Training Compliance", description: "% of employees completing mandatory compliance training on schedule", measurement_method: "Completed on time / Total required × 100", target: "≥95%", frequency: "Quarterly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "Recruitment Support", kpi_name: "Job Posting Timeliness", description: "% of approved job postings published within 24 hours of approval", measurement_method: "On-time posts / Total approved × 100", target: "≥90%", frequency: "Weekly", weight: 6 },
  { department: "HR", role: "Mid HR", task_area: "Recruitment Support", kpi_name: "Candidate Screening Turnaround", description: "Average days to screen and shortlist candidates after a job posting goes live", measurement_method: "Sum of days / Total requisitions", target: "≤3 days", frequency: "Weekly", weight: 7 },
  { department: "HR", role: "Mid HR", task_area: "Recruitment Support", kpi_name: "Interview Scheduling Accuracy", description: "% of interviews scheduled with no rescheduling required", measurement_method: "No-reschedule interviews / Total scheduled × 100", target: "≥85%", frequency: "Monthly", weight: 6 },
];

const SENIOR_ENGINEER_KPIS: KpiSeed[] = [
  { department: "Engineering", role: "Senior Engineer", task_area: "Code Quality", kpi_name: "Code Review Participation Rate", description: "% of PRs reviewed within 24 hours of assignment", measurement_method: "Reviews completed on time / Total PR assignments × 100", target: "≥90%", frequency: "Monthly", weight: 7 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Code Quality", kpi_name: "Bug Escape Rate", description: "% of shipped features with post-release bugs reported", measurement_method: "Post-release bugs / Features shipped × 100", target: "≤5%", frequency: "Monthly", weight: 8 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Code Quality", kpi_name: "Technical Debt Reduction", description: "% of identified technical debt items resolved per sprint", measurement_method: "Resolved debt items / Total debt backlog × 100", target: "≥20%", frequency: "Monthly", weight: 6 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Code Quality", kpi_name: "Code Coverage", description: "% of codebase covered by automated tests", measurement_method: "Lines covered by tests / Total lines × 100", target: "≥80%", frequency: "Monthly", weight: 7 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Delivery", kpi_name: "Sprint Velocity Consistency", description: "% variance from the team's rolling average sprint velocity", measurement_method: "1 - (|Sprint velocity - Avg velocity| / Avg velocity) × 100", target: "≤15% variance", frequency: "Monthly", weight: 8 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Delivery", kpi_name: "On-Time Feature Delivery Rate", description: "% of features delivered by the agreed deadline", measurement_method: "On-time deliveries / Total committed features × 100", target: "≥85%", frequency: "Monthly", weight: 9 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Delivery", kpi_name: "Story Point Accuracy", description: "% accuracy of initial story point estimates versus actual effort", measurement_method: "Accurate estimates / Total estimates × 100", target: "≥75%", frequency: "Monthly", weight: 6 },
  { department: "Engineering", role: "Senior Engineer", task_area: "System Reliability", kpi_name: "System Uptime", description: "% of time production systems are operational and available", measurement_method: "Uptime minutes / Total minutes × 100", target: "≥99.5%", frequency: "Monthly", weight: 9 },
  { department: "Engineering", role: "Senior Engineer", task_area: "System Reliability", kpi_name: "Mean Time to Recovery (MTTR)", description: "Average time to restore service after a production incident", measurement_method: "Sum of downtime / Number of incidents", target: "≤2 hours", frequency: "Monthly", weight: 8 },
  { department: "Engineering", role: "Senior Engineer", task_area: "System Reliability", kpi_name: "Incident Response Time", description: "Average time to acknowledge and begin responding to production incidents", measurement_method: "Sum of first-response times / Number of incidents", target: "≤15 minutes", frequency: "Monthly", weight: 7 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Architecture & Leadership", kpi_name: "Design Review Completion Rate", description: "% of architecture decisions that received a formal design review before implementation", measurement_method: "Reviewed decisions / Total decisions × 100", target: "≥90%", frequency: "Quarterly", weight: 7 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Architecture & Leadership", kpi_name: "Mentoring Sessions Conducted", description: "Number of knowledge-sharing or mentoring sessions held per quarter", measurement_method: "Count of sessions conducted", target: "≥4 sessions", frequency: "Quarterly", weight: 5 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Architecture & Leadership", kpi_name: "Cross-Team Collaboration Score", description: "Average satisfaction score from other teams after collaboration", measurement_method: "Survey score / Max score", target: "≥4/5", frequency: "Quarterly", weight: 5 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Security & Compliance", kpi_name: "Security Vulnerability Resolution Rate", description: "% of critical/high vulnerabilities resolved within agreed SLA", measurement_method: "Resolved within SLA / Total critical+high vulnerabilities × 100", target: "≥95%", frequency: "Monthly", weight: 8 },
  { department: "Engineering", role: "Senior Engineer", task_area: "Security & Compliance", kpi_name: "Security Review Participation", description: "% of new features with a completed security review before release", measurement_method: "Features with security review / Total features × 100", target: "≥95%", frequency: "Monthly", weight: 7 },
];

const MID_ENGINEER_KPIS: KpiSeed[] = [
  { department: "Engineering", role: "Mid Engineer", task_area: "Task Completion", kpi_name: "Sprint Task Completion Rate", description: "% of assigned sprint tasks completed by the end of the sprint", measurement_method: "Tasks completed / Tasks committed × 100", target: "≥90%", frequency: "Weekly", weight: 9 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Task Completion", kpi_name: "Story Point Accuracy", description: "% accuracy of story point estimates compared to actual effort logged", measurement_method: "Accurate estimates / Total estimates × 100", target: "≥70%", frequency: "Monthly", weight: 6 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Task Completion", kpi_name: "Backlog Grooming Participation", description: "% of backlog grooming sessions actively attended and contributed to", measurement_method: "Sessions attended / Total sessions × 100", target: "≥90%", frequency: "Monthly", weight: 5 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Code Quality", kpi_name: "PR Review Turnaround Time", description: "Average hours to complete a code review request", measurement_method: "Sum of review hours / Total PR review requests", target: "≤4 hours", frequency: "Weekly", weight: 7 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Code Quality", kpi_name: "Bug Fix Turnaround Time", description: "Average days to resolve assigned bugs from assignment to closure", measurement_method: "Sum of resolution days / Total bugs assigned", target: "≤2 days", frequency: "Weekly", weight: 8 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Code Quality", kpi_name: "Unit Test Coverage", description: "% of new code covered by unit tests in submitted PRs", measurement_method: "Lines with test coverage / Total new lines × 100", target: "≥75%", frequency: "Monthly", weight: 7 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Development Practices", kpi_name: "Commit Frequency", description: "Average number of commits per working day", measurement_method: "Total commits / Working days in period", target: "≥2 commits/day", frequency: "Weekly", weight: 5 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Development Practices", kpi_name: "Documentation Completeness", description: "% of developed features with up-to-date technical documentation", measurement_method: "Documented features / Total features shipped × 100", target: "≥85%", frequency: "Monthly", weight: 6 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Development Practices", kpi_name: "CI/CD Pipeline Success Rate", description: "% of CI/CD pipeline runs that succeed without manual intervention", measurement_method: "Successful pipeline runs / Total runs × 100", target: "≥90%", frequency: "Monthly", weight: 7 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Collaboration", kpi_name: "Daily Standup Attendance", description: "% of daily standups attended and contributed to with a meaningful update", measurement_method: "Standups attended / Total standups × 100", target: "≥95%", frequency: "Weekly", weight: 6 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Collaboration", kpi_name: "PR Feedback Quality Score", description: "Average quality rating of code review feedback provided to peers", measurement_method: "Sum of peer ratings / Total rated reviews", target: "≥4/5", frequency: "Monthly", weight: 5 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Collaboration", kpi_name: "Incident Response Participation", description: "% of on-call incidents responded to within the agreed SLA", measurement_method: "On-time responses / Total on-call incidents × 100", target: "≥95%", frequency: "Monthly", weight: 8 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Learning & Growth", kpi_name: "Training Completion Rate", description: "% of assigned training modules completed on time", measurement_method: "Completed modules / Total assigned × 100", target: "≥95%", frequency: "Quarterly", weight: 7 },
  { department: "Engineering", role: "Mid Engineer", task_area: "Learning & Growth", kpi_name: "Certification Progress", description: "% completion of the agreed certification learning path per quarter", measurement_method: "Milestones completed / Total milestones × 100", target: "≥50% per quarter", frequency: "Quarterly", weight: 5 },
];

async function roleExists(role: string): Promise<boolean> {
  const result = await db.execute(sql`SELECT COUNT(*) as count FROM hr_kpi_templates WHERE role = ${role}`);
  const row = ((result as any).rows?.[0] ?? (result as any)[0]) as Record<string, unknown>;
  return Number(row?.count ?? 0) > 0;
}

async function seedRoleKpis(kpis: KpiSeed[]): Promise<void> {
  for (const k of kpis) {
    await db.execute(
      sql`INSERT INTO hr_kpi_templates (department, role, task_area, kpi_name, description, measurement_method, target, frequency, weight)
          VALUES (${k.department}, ${k.role}, ${k.task_area}, ${k.kpi_name}, ${k.description}, ${k.measurement_method}, ${k.target}, ${k.frequency}, ${k.weight})`
    );
  }
}

export async function seedKpiTemplatesIfEmpty(): Promise<void> {
  const hrSeniorExists = await roleExists("Senior HR");
  const hrMidExists = await roleExists("Mid HR");
  const engSeniorExists = await roleExists("Senior Engineer");
  const engMidExists = await roleExists("Mid Engineer");

  const toSeed: KpiSeed[] = [];
  if (!hrSeniorExists) toSeed.push(...SENIOR_HR_KPIS);
  if (!hrMidExists) toSeed.push(...MID_HR_KPIS);
  if (!engSeniorExists) toSeed.push(...SENIOR_ENGINEER_KPIS);
  if (!engMidExists) toSeed.push(...MID_ENGINEER_KPIS);

  if (toSeed.length === 0) {
    console.log("KPI templates already seeded for all roles. Skipping.");
    return;
  }

  if (!hrSeniorExists || !hrMidExists) {
    console.log("Seeding HR KPI templates…");
    if (!hrSeniorExists) await seedRoleKpis(SENIOR_HR_KPIS);
    if (!hrMidExists) await seedRoleKpis(MID_HR_KPIS);
  }
  if (!engSeniorExists || !engMidExists) {
    console.log("Seeding Engineering KPI templates…");
    if (!engSeniorExists) await seedRoleKpis(SENIOR_ENGINEER_KPIS);
    if (!engMidExists) await seedRoleKpis(MID_ENGINEER_KPIS);
  }

  const total = (!hrSeniorExists ? SENIOR_HR_KPIS.length : 0)
    + (!hrMidExists ? MID_HR_KPIS.length : 0)
    + (!engSeniorExists ? SENIOR_ENGINEER_KPIS.length : 0)
    + (!engMidExists ? MID_ENGINEER_KPIS.length : 0);
  console.log(`Seeded ${total} new KPI templates.`);
}
