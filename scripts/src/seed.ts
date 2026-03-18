import { db, departmentsTable, usersTable, documentsTable, objectivesTable } from "@workspace/db";
import crypto from "crypto";

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

async function seed() {
  console.log("Seeding database...");

  const existingDepts = await db.select().from(departmentsTable);
  if (existingDepts.length > 0) {
    console.log("Database already seeded. Skipping.");
    process.exit(0);
  }

  const [hrDept] = await db.insert(departmentsTable).values({
    name: "HR",
    description: "Human Resources Department",
  }).returning();

  const [engDept] = await db.insert(departmentsTable).values({
    name: "Engineering",
    description: "Software Engineering Department",
  }).returning();

  console.log(`Created departments: HR (id: ${hrDept.id}), Engineering (id: ${engDept.id})`);

  const [superAdmin] = await db.insert(usersTable).values({
    username: "superadmin",
    email: "admin@company.com",
    passwordHash: hashPassword("admin123"),
    role: "SUPER_ADMIN",
    isVerified: true,
  }).returning();

  const [manager] = await db.insert(usersTable).values({
    username: "hrmanager",
    email: "manager@company.com",
    passwordHash: hashPassword("manager123"),
    role: "MANAGER",
    departmentId: hrDept.id,
    isVerified: true,
  }).returning();

  const [employee] = await db.insert(usersTable).values({
    username: "johndoe",
    email: "john@company.com",
    passwordHash: hashPassword("employee123"),
    role: "EMPLOYEE",
    departmentId: hrDept.id,
    isVerified: true,
  }).returning();

  console.log(`Created users: superadmin (id: ${superAdmin.id}), hrmanager (id: ${manager.id}), johndoe (id: ${employee.id})`);

  await db.insert(documentsTable).values([
    {
      title: "Employee Code of Conduct",
      content: "All employees are expected to maintain professional behavior at all times. This includes treating colleagues with respect, maintaining confidentiality of company information, and adhering to workplace safety protocols.",
      type: "POLICY",
      departmentId: hrDept.id,
    },
    {
      title: "Leave Request Procedure",
      content: "1. Submit leave request through the portal at least 3 business days in advance.\n2. Manager reviews and approves/rejects within 24 hours.\n3. HR records the approved leave.\n4. Employee receives email confirmation.",
      type: "PROCEDURE",
      departmentId: hrDept.id,
    },
    {
      title: "Performance Review Policy",
      content: "Performance reviews are conducted quarterly. Each employee will be evaluated based on their KPIs and OKRs. Reviews include self-assessment, peer feedback, and manager evaluation.",
      type: "POLICY",
      departmentId: hrDept.id,
    },
  ]);

  await db.insert(objectivesTable).values([
    {
      title: "Complete Onboarding Training",
      type: "KPI",
      targetValue: 100,
      currentValue: 75,
      departmentId: hrDept.id,
      assignedUserId: employee.id,
    },
    {
      title: "Employee Satisfaction Score",
      type: "KPI",
      targetValue: 90,
      currentValue: 82,
      departmentId: hrDept.id,
      assignedUserId: employee.id,
    },
    {
      title: "Improve Team Communication",
      type: "OKR",
      targetValue: 100,
      currentValue: 60,
      departmentId: hrDept.id,
      assignedUserId: employee.id,
    },
    {
      title: "Reduce Onboarding Time",
      type: "OKR",
      targetValue: 30,
      currentValue: 22,
      departmentId: hrDept.id,
      assignedUserId: manager.id,
    },
  ]);

  console.log("Seeded documents and objectives.");
  console.log("\n--- Login Credentials ---");
  console.log("Super Admin: admin@company.com / admin123");
  console.log("Manager: manager@company.com / manager123");
  console.log("Employee: john@company.com / employee123");
  console.log("-------------------------");

  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
