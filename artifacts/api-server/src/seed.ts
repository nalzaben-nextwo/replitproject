import { db, departmentsTable, usersTable, documentsTable, objectivesTable, feedPostsTable } from "@workspace/db";
import crypto from "crypto";

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export async function seedIfEmpty() {
  const existingDepts = await db.select().from(departmentsTable);
  if (existingDepts.length > 0) {
    console.log("Database already seeded. Skipping.");
    return;
  }

  console.log("Seeding database...");

  const [hrDept] = await db.insert(departmentsTable).values({
    name: "HR",
    description: "Human Resources Department",
  }).returning();

  const [engDept] = await db.insert(departmentsTable).values({
    name: "Engineering",
    description: "Software Engineering Department",
  }).returning();

  const [superAdmin] = await db.insert(usersTable).values({
    username: "superadmin",
    email: "admin@company.com",
    passwordHash: hashPassword("admin123"),
    role: "SUPER_ADMIN",
    isVerified: true,
    avatarEmoji: "🧙",
    title: "Quest Crusher",
    currentStreak: 5,
  }).returning();

  const [manager] = await db.insert(usersTable).values({
    username: "hrmanager",
    email: "manager@company.com",
    passwordHash: hashPassword("manager123"),
    role: "MANAGER",
    departmentId: hrDept.id,
    isVerified: true,
    avatarEmoji: "🦸",
    title: "Policy Paladin",
    currentStreak: 3,
  }).returning();

  const [employee] = await db.insert(usersTable).values({
    username: "johndoe",
    email: "john@company.com",
    passwordHash: hashPassword("employee123"),
    role: "EMPLOYEE",
    departmentId: hrDept.id,
    isVerified: true,
    avatarEmoji: "🦊",
    title: "KPI Hunter",
    currentStreak: 2,
  }).returning();

  const [engUser] = await db.insert(usersTable).values({
    username: "alice",
    email: "alice@company.com",
    passwordHash: hashPassword("alice123"),
    role: "EMPLOYEE",
    departmentId: engDept.id,
    isVerified: true,
    avatarEmoji: "🧑‍💻",
    title: "OKR Wizard",
    currentStreak: 7,
  }).returning();

  await db.insert(documentsTable).values([
    {
      title: "Employee Code of Conduct",
      content: "All employees are expected to maintain professional behavior at all times. This includes treating colleagues with respect, maintaining confidentiality of company information, and adhering to workplace safety protocols.",
      type: "POLICY",
      status: "APPROVED",
      departmentId: hrDept.id,
      authorId: manager.id,
    },
    {
      title: "Leave Request Procedure",
      content: "1. Submit leave request through the portal at least 3 business days in advance.\n2. Manager reviews and approves/rejects within 24 hours.\n3. HR records the approved leave.\n4. Employee receives email confirmation.",
      type: "PROCEDURE",
      status: "APPROVED",
      departmentId: hrDept.id,
      authorId: manager.id,
    },
    {
      title: "Performance Review Policy",
      content: "Performance reviews are conducted quarterly. Each employee will be evaluated based on their KPIs and OKRs. Reviews include self-assessment, peer feedback, and manager evaluation.",
      type: "POLICY",
      status: "APPROVED",
      departmentId: hrDept.id,
      authorId: manager.id,
    },
    {
      title: "Remote Work Guidelines",
      content: "Employees are expected to be available during core hours (10am–3pm). Please ensure a distraction-free environment for video calls. All work items must be tracked in the portal.",
      type: "GUIDE",
      status: "DRAFT",
      departmentId: hrDept.id,
      authorId: employee.id,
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
      currentValue: 90,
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
    {
      title: "Ship Feature Velocity",
      type: "KPI",
      targetValue: 20,
      currentValue: 18,
      departmentId: engDept.id,
      assignedUserId: engUser.id,
    },
    {
      title: "Reduce Bug Rate",
      type: "OKR",
      targetValue: 100,
      currentValue: 100,
      departmentId: engDept.id,
      assignedUserId: engUser.id,
    },
  ]);

  // Seed the Hype Board with sample posts
  await db.insert(feedPostsTable).values([
    {
      content: "🚀 alice just hit 100% on \"Reduce Bug Rate\"! Zero bugs this sprint — LEGENDARY! 🏆",
      authorId: null,
      departmentId: engDept.id,
      isAutomatedAchievement: true,
      reactions: { fire: 8, party: 5, rocket: 12 },
    },
    {
      content: "🎉 johndoe's \"Employee Satisfaction Score\" KPI hit the TARGET! That's what dedication looks like! 💯",
      authorId: null,
      departmentId: hrDept.id,
      isAutomatedAchievement: true,
      reactions: { fire: 4, party: 7, rocket: 2 },
    },
    {
      content: "Just submitted my Remote Work Guidelines draft for review. Fingers crossed the manager approves! 🤞",
      authorId: employee.id,
      departmentId: hrDept.id,
      isAutomatedAchievement: false,
      reactions: { fire: 1, party: 3, rocket: 0 },
    },
    {
      content: "🔥 hrmanager is on a 3-week streak! Consistency is the ultimate superpower. Keep it going! 💪",
      authorId: null,
      departmentId: hrDept.id,
      isAutomatedAchievement: true,
      reactions: { fire: 6, party: 2, rocket: 4 },
    },
  ]);

  console.log("Database seeded successfully.");
  console.log("Login credentials:");
  console.log("  Super Admin: admin@company.com / admin123");
  console.log("  Manager: manager@company.com / manager123");
  console.log("  Employee: john@company.com / employee123");
  console.log("  Eng Employee: alice@company.com / alice123");
}
