import { db, departmentsTable, usersTable, documentsTable, objectivesTable, feedPostsTable, transactionsTable, shopItemsTable } from "@workspace/db";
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
    name: "HR Guild",
    description: "The Human Resources Guild — masters of policy and procedure.",
  }).returning();

  const [engDept] = await db.insert(departmentsTable).values({
    name: "Engineering Guild",
    description: "The Engineering Guild — slayers of bugs and builders of features.",
  }).returning();

  const [superAdmin] = await db.insert(usersTable).values({
    username: "superadmin",
    email: "admin@company.com",
    passwordHash: hashPassword("admin123"),
    role: "SUPER_ADMIN",
    isVerified: true,
    avatarEmoji: "🧙",
    title: "Game Master",
    currentStreak: 12,
    level: 99,
    xp: 98000,
    goldBalance: 9999,
  }).returning();

  const [manager] = await db.insert(usersTable).values({
    username: "hrmanager",
    email: "manager@company.com",
    passwordHash: hashPassword("manager123"),
    role: "MANAGER",
    departmentId: hrDept.id,
    isVerified: true,
    avatarEmoji: "🦸",
    title: "Guild Leader",
    currentStreak: 8,
    level: 42,
    xp: 18500,
    goldBalance: 2450,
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
    currentStreak: 5,
    level: 17,
    xp: 4200,
    goldBalance: 680,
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
    currentStreak: 14,
    level: 31,
    xp: 11800,
    goldBalance: 1340,
  }).returning();

  await db.insert(documentsTable).values([
    {
      title: "Employee Code of Conduct",
      content: "All employees are expected to maintain professional behavior at all times. This includes treating colleagues with respect, maintaining confidentiality of company information, and adhering to workplace safety protocols.",
      type: "POLICY",
      status: "APPROVED",
      departmentId: hrDept.id,
      authorId: manager.id,
      goldReward: 75,
      quizQuestions: [
        {
          question: "Which of the following best describes the core expectation in the Code of Conduct?",
          options: ["Work as many hours as possible", "Treat colleagues with respect and maintain confidentiality", "Complete all KPIs by end of month", "Attend every company meeting"],
          correctIndex: 1,
        },
        {
          question: "What should you do if you become aware of a confidentiality breach?",
          options: ["Ignore it and move on", "Share it with friends outside the company", "Report it to your manager or HR immediately", "Post about it on social media"],
          correctIndex: 2,
        },
        {
          question: "Workplace safety protocols are:",
          options: ["Optional suggestions", "Only for the factory floor", "Mandatory for all employees", "Only for managers to follow"],
          correctIndex: 2,
        },
      ],
    },
    {
      title: "Leave Request Procedure",
      content: "1. Submit leave request through the portal at least 3 business days in advance.\n2. Manager reviews and approves/rejects within 24 hours.\n3. HR records the approved leave.\n4. Employee receives email confirmation.",
      type: "PROCEDURE",
      status: "APPROVED",
      departmentId: hrDept.id,
      authorId: manager.id,
      goldReward: 60,
      quizQuestions: [
        {
          question: "How many business days in advance must you submit a leave request?",
          options: ["1 day", "2 days", "3 days", "5 days"],
          correctIndex: 2,
        },
        {
          question: "How long does a manager have to review a leave request?",
          options: ["12 hours", "24 hours", "48 hours", "1 week"],
          correctIndex: 1,
        },
        {
          question: "What happens after your leave is approved?",
          options: ["Nothing, you just go on leave", "HR records it and you receive email confirmation", "You must re-submit the following week", "You pay a processing fee"],
          correctIndex: 1,
        },
      ],
    },
    {
      title: "Performance Review Policy",
      content: "Performance reviews are conducted quarterly. Each employee will be evaluated based on their KPIs and OKRs. Reviews include self-assessment, peer feedback, and manager evaluation.",
      type: "POLICY",
      status: "APPROVED",
      departmentId: hrDept.id,
      authorId: manager.id,
      goldReward: 80,
      quizQuestions: [
        {
          question: "How often are performance reviews conducted?",
          options: ["Monthly", "Quarterly", "Annually", "Every 2 years"],
          correctIndex: 1,
        },
        {
          question: "Which of the following is NOT part of a performance review?",
          options: ["Self-assessment", "Peer feedback", "Manager evaluation", "Background check"],
          correctIndex: 3,
        },
        {
          question: "Performance reviews are based on:",
          options: ["Years of service only", "KPIs and OKRs", "Attendance records only", "Social media presence"],
          correctIndex: 1,
        },
      ],
    },
    {
      title: "Remote Work Guidelines",
      content: "Employees are expected to be available during core hours (10am–3pm). Please ensure a distraction-free environment for video calls. All work items must be tracked in the portal.",
      type: "GUIDE",
      status: "DRAFT",
      departmentId: hrDept.id,
      authorId: employee.id,
      goldReward: 50,
      quizQuestions: null,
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

  await db.insert(feedPostsTable).values([
    {
      content: "⚔️ alice dealt 100 damage to the \"Reduce Bug Rate\" Boss! BOSS DEFEATED! Zero bugs this sprint — LEGENDARY! 🏆",
      authorId: null,
      departmentId: engDept.id,
      isAutomatedAchievement: true,
      reactions: { fire: 8, party: 5, rocket: 12 },
    },
    {
      content: "🎉 johndoe cleared the \"Employee Satisfaction Quest\"! KPI hit the TARGET! Guild morale +10! 💯",
      authorId: null,
      departmentId: hrDept.id,
      isAutomatedAchievement: true,
      reactions: { fire: 4, party: 7, rocket: 2 },
    },
    {
      content: "📜 Just submitted the Remote Work Guidelines Quest for Guild Leader approval. Fingers crossed! 🤞",
      authorId: employee.id,
      departmentId: hrDept.id,
      isAutomatedAchievement: false,
      reactions: { fire: 1, party: 3, rocket: 0 },
    },
    {
      content: "🔥 hrmanager is on an 8-day Streak! Consistency is the ultimate superpower. The Guild salutes you! 💪",
      authorId: null,
      departmentId: hrDept.id,
      isAutomatedAchievement: true,
      reactions: { fire: 6, party: 2, rocket: 4 },
    },
    {
      content: "🎰 alice spun the Daily Wheel and won 150 Gold! Luck stat is maxed today! 🍀",
      authorId: null,
      departmentId: engDept.id,
      isAutomatedAchievement: true,
      reactions: { fire: 3, party: 9, rocket: 1 },
    },
  ]);

  await db.insert(transactionsTable).values([
    { userId: employee.id, amount: 75, type: "EARN", description: "Cleared Quest: Employee Code of Conduct" },
    { userId: employee.id, amount: 60, type: "EARN", description: "Cleared Quest: Leave Request Procedure" },
    { userId: employee.id, amount: 50, type: "EARN", description: "Daily Login Bonus (Day 5 streak)" },
    { userId: employee.id, amount: 100, type: "SPEND", description: "Purchased: Dragon Border" },
    { userId: engUser.id, amount: 80, type: "EARN", description: "Cleared Quest: Performance Review Policy" },
    { userId: engUser.id, amount: 150, type: "EARN", description: "Daily Spin Wheel — Lucky Roll!" },
    { userId: engUser.id, amount: 200, type: "EARN", description: "Boss Defeated: Reduce Bug Rate (Guild Bonus)" },
    { userId: manager.id, amount: 100, type: "EARN", description: "Daily Login Bonus (Day 8 streak)" },
  ]);

  await db.insert(shopItemsTable).values([
    { name: "Dragon Border", description: "Surround your avatar with an epic dragon flame border. Fear me.", cost: 100, category: "BORDER", emoji: "🐉" },
    { name: "Crystal Mage Hat", description: "A legendary hat worn only by the wisest of Game Masters.", cost: 250, category: "AVATAR", emoji: "🎩" },
    { name: "Golden Aura", description: "Bathe your profile in golden light. Because you earned it.", cost: 500, category: "BORDER", emoji: "✨" },
    { name: "Extra Day Off", description: "Redeem for one additional PTO day. Subject to manager approval.", cost: 2000, category: "PERK", emoji: "🏖️" },
    { name: "Coffee Voucher", description: "One free coffee from the company café. Fuel for the grind.", cost: 150, category: "PERK", emoji: "☕" },
    { name: "Neon Skull Mask", description: "Cyberpunk-style cosmetic overlay. Intimidate your colleagues.", cost: 300, category: "COSMETIC", emoji: "💀" },
    { name: "Rainbow Trail", description: "Leave a rainbow trail everywhere you go. Pure serotonin.", cost: 400, category: "COSMETIC", emoji: "🌈" },
    { name: "Lunch with CEO", description: "Spend 30 minutes with the CEO. Ask anything. No pressure.", cost: 5000, category: "PERK", emoji: "🍽️" },
  ]);

  console.log("Database seeded successfully.");
  console.log("Login credentials:");
  console.log("  Game Master (Admin): admin@company.com / admin123");
  console.log("  Guild Leader (Manager): manager@company.com / manager123");
  console.log("  Adventurer (Employee): john@company.com / employee123");
  console.log("  Adventurer (Engineer): alice@company.com / alice123");
}
