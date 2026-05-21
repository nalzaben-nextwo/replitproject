import { Router, type IRouter } from "express";
import { db, usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function parseMonth(monthStr: string): { year: number; month: number } | null {
  const match = monthStr.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  return { year: parseInt(match[1]), month: parseInt(match[2]) };
}

function monthKey(dateStr: string | null): string | null {
  if (!dateStr) return null;
  const m = dateStr.match(/^(\d{4}-\d{2})/);
  return m ? m[1] : null;
}

function isSuperAdmin(req: any): boolean {
  return req.user?.role === "SUPER_ADMIN";
}

// GET /hr/metrics?month=YYYY-MM&departmentId=N
router.get("/hr/metrics", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const monthParam = (req.query.month as string) || new Date().toISOString().slice(0, 7);
    const parsed = parseMonth(monthParam);
    if (!parsed) return void res.status(400).json({ message: "Invalid month format. Use YYYY-MM" });

    // Managers are always restricted to their own department
    let effectiveDepartmentId: number | null;
    if (isSuperAdmin(req)) {
      effectiveDepartmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    } else {
      effectiveDepartmentId = (req as any).user?.departmentId ?? null;
      if (!effectiveDepartmentId) {
        return void res.status(403).json({ message: "No department assigned" });
      }
    }

    let allUsers = await db.select().from(usersTable);
    if (effectiveDepartmentId) {
      allUsers = allUsers.filter(u => u.departmentId === effectiveDepartmentId);
    }

    const newHires = allUsers.filter(u => monthKey(u.workStartDate) === monthParam);
    const resignations = allUsers.filter(u => monthKey((u as any).resignedAt) === monthParam);
    const totalActive = allUsers.filter(u => (u as any).employmentStatus !== "RESIGNED").length;

    const hiresByClient: Record<string, number> = {};
    for (const u of newHires) {
      const client = (u as any).clientName || "Unassigned";
      hiresByClient[client] = (hiresByClient[client] || 0) + 1;
    }

    const startHeadcount = totalActive + resignations.length;
    const avgHeadcount = (startHeadcount + totalActive) / 2;
    const turnoverRate = avgHeadcount > 0
      ? Math.round((resignations.length / avgHeadcount) * 100 * 10) / 10
      : 0;

    const history: { month: string; hires: number; resignations: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(parsed.year, parsed.month - 1 - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const hires = allUsers.filter(u => monthKey(u.workStartDate) === key).length;
      const resigns = allUsers.filter(u => monthKey((u as any).resignedAt) === key).length;
      const label = d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
      history.push({ month: label, hires, resignations: resigns });
    }

    const resignationDetails = resignations.map(u => ({
      id: u.id,
      username: u.username,
      email: u.email,
      departmentId: u.departmentId,
      resignedAt: (u as any).resignedAt,
      clientName: (u as any).clientName || null,
    }));

    const newHireDetails = newHires.map(u => ({
      id: u.id,
      username: u.username,
      email: u.email,
      departmentId: u.departmentId,
      workStartDate: u.workStartDate,
      clientName: (u as any).clientName || null,
      employmentStatus: (u as any).employmentStatus,
    }));

    res.json({
      month: monthParam,
      newHiresCount: newHires.length,
      resignationsCount: resignations.length,
      totalActive,
      turnoverRate,
      hiresByClient: Object.entries(hiresByClient).map(([client, count]) => ({ client, count })),
      history,
      newHireDetails,
      resignationDetails,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to load metrics" });
  }
});

// PATCH /hr/users/:id
router.patch("/hr/users/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const userId = Number(req.params["id"]);
    const { employmentStatus, resignedAt, clientName, workStartDate } = req.body as Record<string, unknown>;

    const [target] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
    if (!target) return void res.status(404).json({ message: "User not found" });

    // Managers may only update users in their own department
    if (!isSuperAdmin(req)) {
      const callerDeptId = (req as any).user?.departmentId ?? null;
      if (target.departmentId !== callerDeptId) {
        return void res.status(403).json({ message: "Access denied: user belongs to a different department" });
      }
      if (target.role === "MANAGER" || target.role === "SUPER_ADMIN") {
        return void res.status(403).json({ message: "Managers cannot edit other managers or administrators" });
      }
    }

    const updates: Record<string, unknown> = {};
    if (typeof employmentStatus === "string" && ["ACTIVE", "RESIGNED", "ON_LEAVE"].includes(employmentStatus)) {
      updates["employmentStatus"] = employmentStatus;
    }
    if (resignedAt !== undefined) updates["resignedAt"] = resignedAt || null;
    if (clientName !== undefined) updates["clientName"] = clientName || null;
    if (typeof workStartDate === "string") updates["workStartDate"] = workStartDate || null;

    const [updated] = await db.update(usersTable)
      .set(updates as any)
      .where(eq(usersTable.id, userId))
      .returning();

    // Auto-create HR task record
    const isHire = employmentStatus === "ACTIVE" && workStartDate;
    const isResign = employmentStatus === "RESIGNED";
    if (isHire || isResign) {
      const taskType = isHire ? "NEW_HIRE" : "RESIGNATION";
      const eventDate = isHire ? String(workStartDate) : String(resignedAt || "");
      const creatorId = (req as any).user?.id ?? null;
      await db.execute(sql`
        INSERT INTO hr_tasks (task_type, employee_id, employee_name, department_id, client_name, event_date, status, created_by)
        VALUES (${taskType}, ${userId}, ${updated.username}, ${updated.departmentId ?? null},
                ${clientName as string || null}, ${eventDate}, 'PENDING', ${creatorId})
        ON CONFLICT DO NOTHING
      `);
    }

    res.json({
      id: updated.id,
      username: updated.username,
      email: updated.email,
      employmentStatus: (updated as any).employmentStatus,
      resignedAt: (updated as any).resignedAt,
      clientName: (updated as any).clientName,
      workStartDate: updated.workStartDate,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to update data" });
  }
});

// ─── HR Tasks ────────────────────────────────────────────────────────────────

// GET /hr/tasks?status=&type=&departmentId=
router.get("/hr/tasks", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const status = req.query["status"] as string | undefined;
    const type   = req.query["type"]   as string | undefined;

    // Managers are always restricted to their own department
    let effectiveDeptId: number | null;
    if (isSuperAdmin(req)) {
      effectiveDeptId = req.query["departmentId"] ? Number(req.query["departmentId"]) : null;
    } else {
      effectiveDeptId = (req as any).user?.departmentId ?? null;
      if (!effectiveDeptId) {
        return void res.status(403).json({ message: "No department assigned" });
      }
    }

    let q = sql`
      SELECT t.*, d.name AS department_name,
             cb.username AS created_by_name
      FROM hr_tasks t
      LEFT JOIN departments d ON d.id = t.department_id
      LEFT JOIN users cb ON cb.id = t.created_by
      WHERE 1=1
    `;
    if (status)         q = sql`${q} AND t.status = ${status}`;
    if (type)           q = sql`${q} AND t.task_type = ${type}`;
    if (effectiveDeptId) q = sql`${q} AND t.department_id = ${effectiveDeptId}`;
    q = sql`${q} ORDER BY t.created_at DESC`;

    const rows = await db.execute(q);
    res.json((rows as any).rows ?? []);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to load HR tasks" });
  }
});

// PATCH /hr/tasks/:id
router.patch("/hr/tasks/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params["id"]);
    const { status, notes } = req.body as Record<string, unknown>;

    // Managers may only update tasks in their own department
    if (!isSuperAdmin(req)) {
      const callerDeptId = (req as any).user?.departmentId ?? null;
      const existing = await db.execute(sql`SELECT department_id FROM hr_tasks WHERE id = ${id}`);
      const task = (existing as any).rows?.[0] ?? null;
      if (!task) return void res.status(404).json({ message: "HR task not found" });
      if (task.department_id !== callerDeptId) {
        return void res.status(403).json({ message: "Access denied: task belongs to a different department" });
      }
    }

    const rows = await db.execute(sql`
      UPDATE hr_tasks
      SET status     = COALESCE(${status as string | undefined}, status),
          notes      = COALESCE(${notes as string | undefined}, notes),
          updated_at = NOW()
      WHERE id = ${id}
      RETURNING *
    `);
    res.json((rows as any).rows?.[0] ?? null);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to update HR task" });
  }
});

// GET /hr/dept-summary?month=YYYY-MM  (all departments' HR metrics)
router.get("/hr/dept-summary", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const monthParam = (req.query.month as string) || new Date().toISOString().slice(0, 7);

    const allUsers = await db.select().from(usersTable);

    let departments: { id: number; name: string }[];
    if (isSuperAdmin(req)) {
      const deptsRows = await db.execute(sql`SELECT id, name FROM departments ORDER BY name`);
      departments = (deptsRows as any).rows ?? [];
    } else {
      // Managers only see their own department
      const callerDeptId = (req as any).user?.departmentId ?? null;
      if (!callerDeptId) {
        return void res.status(403).json({ message: "No department assigned" });
      }
      const deptsRows = await db.execute(sql`SELECT id, name FROM departments WHERE id = ${callerDeptId}`);
      departments = (deptsRows as any).rows ?? [];
    }

    const summary = departments.map(dept => {
      const deptUsers = allUsers.filter(u => u.departmentId === dept.id);
      const newHires = deptUsers.filter(u => {
        const mk = u.workStartDate ? u.workStartDate.slice(0, 7) : null;
        return mk === monthParam;
      }).length;
      const resignations = deptUsers.filter(u => {
        const mk = (u as any).resignedAt ? String((u as any).resignedAt).slice(0, 7) : null;
        return mk === monthParam;
      }).length;
      const totalActive = deptUsers.filter(u => (u as any).employmentStatus !== "RESIGNED").length;
      return { department: dept, newHires, resignations, totalActive };
    });

    // Also get pending HR tasks counts per dept
    const deptIdList = departments.map(d => d.id);
    let taskRows;
    if (deptIdList.length > 0) {
      taskRows = await db.execute(sql`
        SELECT department_id, task_type, COUNT(*) as cnt
        FROM hr_tasks WHERE status != 'DONE'
        AND department_id = ANY(${deptIdList as any})
        GROUP BY department_id, task_type
      `);
    } else {
      taskRows = { rows: [] };
    }
    const taskCounts: Record<number, { hires: number; resignations: number }> = {};
    for (const row of ((taskRows as any).rows ?? [])) {
      const did = row.department_id as number;
      if (!taskCounts[did]) taskCounts[did] = { hires: 0, resignations: 0 };
      if (row.task_type === "NEW_HIRE") taskCounts[did].hires = Number(row.cnt);
      else taskCounts[did].resignations = Number(row.cnt);
    }

    const withTasks = summary.map(s => ({
      ...s,
      pendingHireTasks: taskCounts[s.department.id]?.hires ?? 0,
      pendingResignTasks: taskCounts[s.department.id]?.resignations ?? 0,
    }));

    res.json({ month: monthParam, departments: withTasks });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to load dept summary" });
  }
});

// ─── KPI Templates ────────────────────────────────────────────────────────────

// ─── Spec-aligned HR Ops KPI seed data (7 KPIs, weights from the 2026 workbook) ─
const HR_OPS_SEED = [
  {
    department: "HR Operations", role: "HR Manager", task_area: "Retention Management",
    kpi_name: "Existing Employee Retention",
    description: "Percentage of existing employees retained. Formula: (cohort − exclusions − voluntary) ÷ (cohort − exclusions)",
    measurement_method: "Quarterly: actual retention rate ÷ quarter target (Q1≥97%, Q2≥95%, Q3≥92%, Q4≥90%)",
    target: "Q1≥97% | Q2≥95% | Q3≥92% | Q4≥90%", frequency: "Quarterly", weight: 30,
  },
  {
    department: "HR Operations", role: "HR Manager", task_area: "Retention Management",
    kpi_name: "New Employee Retention (Post-Probation)",
    description: "Percentage of new hires who pass probation and remain with the company. N/A for Q1.",
    measurement_method: "(Passed probation − Left after probation) ÷ Passed probation. Targets: Q2≥95%, Q3≥92%, Q4≥90%",
    target: "Q2≥95% | Q3≥92% | Q4≥90% (N/A in Q1)", frequency: "Quarterly", weight: 15,
  },
  {
    department: "HR Operations", role: "HR Manager", task_area: "Compliance & SLA",
    kpi_name: "Resignation Notification SLA (2-Hour)",
    description: "Percentage of resignations where HRBP is notified within 2 hours of submission.",
    measurement_method: "Notified within 2h ÷ Total resignations. 0 resignations = full score.",
    target: "100%", frequency: "Quarterly", weight: 10,
  },
  {
    department: "HR Operations", role: "HR Manager", task_area: "Retention Management",
    kpi_name: "Leadership Retention",
    description: "Percentage of leadership positions retained through the quarter.",
    measurement_method: "Leaders retained ÷ Leadership count. Full score if no data at quarter-end (pending).",
    target: "100%", frequency: "Quarterly", weight: 10,
  },
  {
    department: "HR Operations", role: "HR Manager", task_area: "Payroll & Admin",
    kpi_name: "Timesheet Submission to Finance",
    description: "Composite of on-time submission and accuracy of timesheets sent to Finance each month.",
    measurement_method: "On-time rate × 0.7 + Accuracy rate × 0.3. Quarterly roll-up of all three months.",
    target: "100% on-time & accurate", frequency: "Monthly", weight: 10,
  },
  {
    department: "HR Operations", role: "HR Manager", task_area: "Engagement",
    kpi_name: "Employee Engagement Survey",
    description: "Semi-annual engagement survey execution. Applies to Q2 (H1) and Q4 (H2) only.",
    measurement_method: "Deployed × 0.4 + min(Response rate÷70%, 1.0) × 0.4 + Action plan × 0.2",
    target: "Deployed + ≥70% response rate + Action plan on time", frequency: "Semiannual", weight: 10,
  },
  {
    department: "HR Operations", role: "HR Manager", task_area: "Audit & Compliance",
    kpi_name: "HR Process Documentation & Audit Compliance",
    description: "Combination of documented HR processes, audit rating, and audit findings closure.",
    measurement_method: "Q1: (docs÷5)×0.6+closure×0.4 | Q2–Q3: (docs÷9)×0.6+closure×0.4 | Q4: (docs÷9)×0.4+rating×0.3+closure×0.3",
    target: "Q1: 5 processes | Q2-Q4: 9 processes + Effective audit rating", frequency: "Quarterly", weight: 15,
  },
];

// GET /hr/kpi-templates?role=&department=
router.get("/hr/kpi-templates", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const role       = req.query["role"]       as string | undefined;
    const department = req.query["department"] as string | undefined;

    // Auto-seed the 7 HR Ops KPIs if none exist yet for "HR Operations" department
    const countRows = await db.execute(sql`SELECT COUNT(*) as cnt FROM hr_kpi_templates WHERE department = 'HR Operations'`);
    const cnt = Number((countRows as any).rows?.[0]?.cnt ?? 0);
    if (cnt === 0) {
      for (const s of HR_OPS_SEED) {
        await db.execute(sql`
          INSERT INTO hr_kpi_templates
            (department, role, task_area, kpi_name, description, measurement_method, target, frequency, weight)
          VALUES
            (${s.department}, ${s.role}, ${s.task_area}, ${s.kpi_name},
             ${s.description}, ${s.measurement_method}, ${s.target}, ${s.frequency}, ${s.weight})
          ON CONFLICT DO NOTHING
        `);
      }
    }

    let q = sql`SELECT * FROM hr_kpi_templates WHERE 1=1`;
    if (role)       q = sql`${q} AND role = ${role}`;
    if (department) q = sql`${q} AND department = ${department}`;
    q = sql`${q} ORDER BY department, role, id`;

    const rows = await db.execute(q);
    res.json((rows as any).rows ?? []);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to load KPI templates" });
  }
});

// POST /hr/kpi-templates (admin only)
router.post("/hr/kpi-templates", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    const { role, department, taskArea, kpiName, description, measurementMethod, target, frequency, weight } = req.body as Record<string, unknown>;
    if (!role || !taskArea || !kpiName) return void res.status(400).json({ message: "role, taskArea, kpiName required" });
    const rows = await db.execute(sql`
      INSERT INTO hr_kpi_templates (department,role,task_area,kpi_name,description,measurement_method,target,frequency,weight)
      VALUES (${department || ""},${role},${taskArea},${kpiName},${description || ""},${measurementMethod || ""},${target || ""},${frequency || ""},${Number(weight) || 0})
      RETURNING *
    `);
    res.status(201).json((rows as any).rows?.[0] ?? null);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to create KPI template" });
  }
});

// DELETE /hr/kpi-templates/:id (admin only)
router.delete("/hr/kpi-templates/:id", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    const id = Number(req.params["id"]);
    await db.execute(sql`DELETE FROM hr_kpi_templates WHERE id = ${id}`);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to delete KPI template" });
  }
});

// ─── Weekly Tracking ──────────────────────────────────────────────────────────

// GET /hr/weekly-tracking?weekLabel=&role=&department=&employeeName=
router.get("/hr/weekly-tracking", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const weekLabel = req.query["weekLabel"] as string | undefined;
    const role = req.query["role"] as string | undefined;
    const department = req.query["department"] as string | undefined;
    const employeeName = req.query["employeeName"] as string | undefined;

    let q = sql`SELECT t.*, k.kpi_name, k.task_area, k.weight, k.target, k.measurement_method, k.frequency
             FROM hr_weekly_tracking t
             LEFT JOIN hr_kpi_templates k ON t.kpi_template_id = k.id
             LEFT JOIN users u ON u.id = t.employee_id
             WHERE 1=1`;
    if (weekLabel) q = sql`${q} AND t.week_label = ${weekLabel}`;
    if (role) q = sql`${q} AND t.role = ${role}`;
    if (department) q = sql`${q} AND k.department = ${department}`;
    if (employeeName) q = sql`${q} AND LOWER(t.employee_name) LIKE ${'%' + employeeName.toLowerCase() + '%'}`;

    // Managers may only see tracking entries for employees in their own department
    if (!isSuperAdmin(req)) {
      const callerDeptId = (req as any).user?.departmentId ?? null;
      if (!callerDeptId) {
        return void res.status(403).json({ message: "No department assigned" });
      }
      q = sql`${q} AND u.department_id = ${callerDeptId}`;
    }

    q = sql`${q} ORDER BY t.id`;

    const rows = await db.execute(q);
    res.json((rows as any).rows ?? []);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to load weekly tracking" });
  }
});

// POST /hr/weekly-tracking
router.post("/hr/weekly-tracking", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const {
      weekLabel, employeeName, role, kpiArea, kpiTemplateId, employeeId,
      status, riskIndicator, pressureLevel, supportNeeded,
      keyNotes, actionPlan, owner, followUpDate,
    } = req.body as Record<string, unknown>;

    if (!weekLabel || !employeeName || !kpiArea) {
      return void res.status(400).json({ message: "weekLabel, employeeName, kpiArea required" });
    }

    // Managers may only create tracking entries for employees in their own department
    // and must provide an employeeId so department ownership can be verified
    if (!isSuperAdmin(req)) {
      const callerDeptId = (req as any).user?.departmentId ?? null;
      if (!callerDeptId) {
        return void res.status(403).json({ message: "No department assigned" });
      }
      if (!employeeId) {
        return void res.status(400).json({ message: "employeeId is required for managers" });
      }
      const [empRecord] = await db.select().from(usersTable).where(eq(usersTable.id, Number(employeeId))).limit(1);
      if (!empRecord) return void res.status(404).json({ message: "Employee not found" });
      if (empRecord.departmentId !== callerDeptId) {
        return void res.status(403).json({ message: "Access denied: employee belongs to a different department" });
      }
    }

    const rows = await db.execute(sql`
      INSERT INTO hr_weekly_tracking
        (week_label,employee_name,role,kpi_area,kpi_template_id,employee_id,status,risk_indicator,pressure_level,support_needed,key_notes,action_plan,owner,follow_up_date)
      VALUES (
        ${weekLabel},${employeeName},${role || ""},${kpiArea},
        ${kpiTemplateId ? Number(kpiTemplateId) : null},${employeeId ? Number(employeeId) : null},
        ${status || "GREEN"},${!!riskIndicator},${pressureLevel || "LOW"},${!!supportNeeded},
        ${keyNotes || ""},${actionPlan || ""},${owner || ""},${followUpDate || ""}
      )
      RETURNING *
    `);
    res.status(201).json((rows as any).rows?.[0] ?? null);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to create tracking entry" });
  }
});

// PATCH /hr/weekly-tracking/:id
router.patch("/hr/weekly-tracking/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params["id"]);
    const {
      status, riskIndicator, pressureLevel, supportNeeded,
      keyNotes, actionPlan, owner, followUpDate,
    } = req.body as Record<string, unknown>;

    // Managers may only update tracking entries for employees in their own department
    if (!isSuperAdmin(req)) {
      const callerDeptId = (req as any).user?.departmentId ?? null;
      const existing = await db.execute(sql`
        SELECT wt.employee_id, u.department_id
        FROM hr_weekly_tracking wt
        LEFT JOIN users u ON u.id = wt.employee_id
        WHERE wt.id = ${id}
      `);
      const record = (existing as any).rows?.[0] ?? null;
      if (!record) return void res.status(404).json({ message: "Tracking entry not found" });
      if (record.department_id !== callerDeptId) {
        return void res.status(403).json({ message: "Access denied: tracking entry belongs to a different department" });
      }
    }

    const rows = await db.execute(sql`
      UPDATE hr_weekly_tracking SET
        status = COALESCE(${status as string | undefined}, status),
        risk_indicator = COALESCE(${riskIndicator !== undefined ? !!riskIndicator : null}, risk_indicator),
        pressure_level = COALESCE(${pressureLevel as string | undefined}, pressure_level),
        support_needed = COALESCE(${supportNeeded !== undefined ? !!supportNeeded : null}, support_needed),
        key_notes = COALESCE(${keyNotes as string | undefined}, key_notes),
        action_plan = COALESCE(${actionPlan as string | undefined}, action_plan),
        owner = COALESCE(${owner as string | undefined}, owner),
        follow_up_date = COALESCE(${followUpDate as string | undefined}, follow_up_date)
      WHERE id = ${id}
      RETURNING *
    `);
    res.json((rows as any).rows?.[0] ?? null);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to update tracking entry" });
  }
});

// DELETE /hr/weekly-tracking/:id
router.delete("/hr/weekly-tracking/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params["id"]);

    // Managers may only delete tracking entries for employees in their own department
    if (!isSuperAdmin(req)) {
      const callerDeptId = (req as any).user?.departmentId ?? null;
      const existing = await db.execute(sql`
        SELECT wt.employee_id, u.department_id
        FROM hr_weekly_tracking wt
        LEFT JOIN users u ON u.id = wt.employee_id
        WHERE wt.id = ${id}
      `);
      const record = (existing as any).rows?.[0] ?? null;
      if (!record) return void res.status(404).json({ message: "Tracking entry not found" });
      if (record.department_id !== callerDeptId) {
        return void res.status(403).json({ message: "Access denied: tracking entry belongs to a different department" });
      }
    }

    await db.execute(sql`DELETE FROM hr_weekly_tracking WHERE id = ${id}`);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to delete tracking entry" });
  }
});

export default router;
