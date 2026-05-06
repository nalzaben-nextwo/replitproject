/**
 * Ask Me — integration tests
 *
 * Tests the retrieval layer + citation/not-covered format rules.
 *
 *   T01  HR question → context returned; contains the policy reference
 *   T02  Same question scoped to Finance → empty context (triggers "Not covered")
 *   T03  Clause formatter produces "Policy X § Y" citation strings
 *   T04  Citation regex (used by the frontend) correctly parses those strings
 *   T05  "Not covered" fallback string matches the required format
 *
 * No LLM calls are made. Embeddings are bypassed by inserting test clauses with a
 * pre-built dummy vector directly via SQL, then running a matching SQL query to
 * test the clause-formatting path without relying on the integration proxy.
 *
 * Run:  pnpm --filter @workspace/api-server test
 */

import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { findRelevantPolicies } from "../routes/openai";

// ── tiny test harness ─────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function assert(label: string, condition: boolean, detail = "") {
  if (condition) {
    console.log(`  ✓ PASS  ${label}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL  ${label}${detail ? `\n         ${detail}` : ""}`);
    failed++;
  }
}

// ── regex constants (mirror what the UI and system prompt use) ────────────────

/** Matches "Policy 12 § 3.1" — the citation format Claude must follow. */
const CITATION_RE = /Policy\s+(\d+)\s+§\s+([\d.]+)/g;

/** Matches the required not-covered fallback reply. */
const NOT_COVERED_RE =
  /^Not covered in current .+ policies\. Please contact .+\.$/;

// ── test data helpers ─────────────────────────────────────────────────────────

const TEST_MARKER = "__ask_me_test__";

/** A 1536-dim unit-like dummy vector: all values 0.025 (l2-norm ≈ 1). */
const DUMMY_VEC = `[${Array(1536).fill("0.025").join(",")}]`;

async function getDeptId(name: string): Promise<number | null> {
  const r = await db.execute(
    sql`SELECT id FROM departments WHERE name = ${name} LIMIT 1`,
  );
  return (r as unknown as { rows: { id: number }[] }).rows[0]?.id ?? null;
}

async function seedTestPolicy(
  title: string,
  deptId: number,
  policyStatement: string,
): Promise<number> {
  const r = await db.execute(sql`
    INSERT INTO policies
      (title, category, department_id, status, policy_statement, created_at, updated_at)
    VALUES
      (${title}, ${TEST_MARKER}, ${deptId}, 'draft', ${policyStatement}, NOW(), NOW())
    RETURNING id
  `);
  return (r as unknown as { rows: { id: number }[] }).rows[0]!.id;
}

/**
 * Insert a test clause with a pre-built dummy embedding so it can be retrieved
 * by the vector-similarity path without calling the OpenAI API.
 */
async function seedTestClause(
  policyId: number,
  clauseNumber: string,
  text: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO clauses (policy_id, clause_number, text, embedding, created_at, updated_at)
    VALUES (${policyId}, ${clauseNumber}, ${text}, ${DUMMY_VEC}::vector, NOW(), NOW())
  `);
}

async function cleanupTestData(): Promise<void> {
  // ON DELETE CASCADE removes clauses automatically
  await db.execute(sql`DELETE FROM policies WHERE category = ${TEST_MARKER}`);
}

// ── clause formatter (mirrors findRelevantPolicies output) ────────────────────

/**
 * Run the same clause query that findRelevantPolicies uses and format the results.
 * Used to test the citation format independently of the embedding API.
 */
async function runClauseQuery(
  policyId: number,
): Promise<Array<{ policy_id: number; clause_number: string; text: string }>> {
  const r = await db.execute(sql`
    SELECT c.clause_number, c.text, p.id AS policy_id
    FROM clauses c
    JOIN policies p ON p.id = c.policy_id
    WHERE c.policy_id = ${policyId}
    ORDER BY c.clause_number
  `);
  return (r as unknown as { rows: Array<{ policy_id: number; clause_number: string; text: string }> }).rows;
}

function formatClauseContext(
  rows: Array<{ policy_id: number; clause_number: string; text: string }>,
): string {
  return rows
    .map(c => `Policy ${c.policy_id} § ${c.clause_number}:\n${c.text}`)
    .join("\n\n");
}

// ── test suite ────────────────────────────────────────────────────────────────

async function runTests() {
  console.log("\nAsk Me — retrieval + citation tests\n");
  console.log("Seeding test data…");

  const hrDeptId      = await getDeptId("HR");
  const financeDeptId = await getDeptId("Finance");

  if (!hrDeptId || !financeDeptId) {
    console.error("ABORT: HR or Finance department not found in the database.");
    process.exit(1);
  }

  const HR_STMT = [
    "3. Resignation Notification SLA",
    "3.1 All resignations must be notified to the HRBP within 2 hours of the employee submitting their notice.",
    "3.2 Zero resignations in a period is considered fully compliant.",
    "3.3 Failure to notify within the SLA triggers an escalation to the HR Manager.",
  ].join("\n");

  const hrPolicyId = await seedTestPolicy(
    `HR Test Policy ${TEST_MARKER}`,
    hrDeptId,
    HR_STMT,
  );

  // Seed clauses with dummy embeddings for the clause-format tests
  await seedTestClause(hrPolicyId, "3.1",
    "All resignations must be notified to the HRBP within 2 hours of the employee submitting their notice.");
  await seedTestClause(hrPolicyId, "3.2",
    "Zero resignations in a period is considered fully compliant.");
  await seedTestClause(hrPolicyId, "3.3",
    "Failure to notify within the SLA triggers an escalation to the HR Manager.");

  console.log("Seeding complete.\n");

  const QUESTION = "What is the resignation notification SLA?";

  // ── T01: HR dept receives context for the resignation question ─────────────
  console.log("T01  HR question → context returned for HR dept");
  {
    const ctx = await findRelevantPolicies(QUESTION, "HR", hrDeptId, false);

    assert("context is non-empty",
           ctx.length > 0,
           "findRelevantPolicies returned empty string");

    assert("context references the test policy by ID",
           ctx.includes(String(hrPolicyId)),
           `expected policy id ${hrPolicyId} in:\n${ctx.slice(0, 300)}`);

    assert("context contains 'resignation' keyword",
           ctx.toLowerCase().includes("resignation"),
           `context:\n${ctx.slice(0, 300)}`);

    assert("context contains the POLICY DOCUMENTS section",
           ctx.includes("POLICY DOCUMENTS") || ctx.includes("RETRIEVED CLAUSES"),
           `context:\n${ctx.slice(0, 300)}`);
  }

  // ── T02: Finance dept gets no context for the HR question ──────────────────
  console.log("\nT02  Same question scoped to Finance → empty context");
  {
    const ctx = await findRelevantPolicies(QUESTION, "Finance", financeDeptId, false);
    assert("context is empty (triggers Not-covered path in Claude)",
           ctx === "",
           `got non-empty context:\n"${ctx.slice(0, 300)}"`);
  }

  // ── T03: Clause formatter produces correct "Policy X § Y" strings ──────────
  console.log("\nT03  Clause formatter produces Policy X § Y citation strings");
  {
    const clauseRows = await runClauseQuery(hrPolicyId);
    const formatted  = formatClauseContext(clauseRows);

    assert("formatted output contains at least one clause",
           clauseRows.length > 0,
           `clauseRows was empty for policy ${hrPolicyId}`);

    assert("formatted output contains § separator",
           formatted.includes("§"),
           `formatted:\n${formatted.slice(0, 300)}`);

    assert("formatted output contains 'Policy <id> § 3.1'",
           formatted.includes(`Policy ${hrPolicyId} § 3.1`),
           `formatted:\n${formatted.slice(0, 300)}`);

    assert("formatted output contains 'Policy <id> § 3.3'",
           formatted.includes(`Policy ${hrPolicyId} § 3.3`),
           `formatted:\n${formatted.slice(0, 300)}`);
  }

  // ── T04: Citation regex parses "Policy X § Y" from a Claude-like response ──
  console.log("\nT04  Citation regex correctly parses Policy X § Y");
  {
    const simulatedResponse = [
      `According to Policy ${hrPolicyId} § 3.1, resignations must be notified within 2 hours.`,
      `See also Policy ${hrPolicyId} § 3.3 for escalation details.`,
    ].join("\n");

    const matches = [...simulatedResponse.matchAll(CITATION_RE)];

    assert("regex finds ≥2 citations",
           matches.length >= 2,
           `found: ${JSON.stringify(matches.map(m => m[0]))}`);

    assert("first citation has correct policy id",
           matches[0]?.[1] === String(hrPolicyId),
           `expected "${hrPolicyId}", got "${matches[0]?.[1]}"`);

    assert("first citation clause number is 3.1",
           matches[0]?.[2] === "3.1",
           `expected "3.1", got "${matches[0]?.[2]}"`);

    assert("second citation clause number is 3.3",
           matches[1]?.[2] === "3.3",
           `expected "3.3", got "${matches[1]?.[2]}"`);
  }

  // ── T05: "Not covered" fallback format validation ─────────────────────────
  console.log("\nT05  Not-covered fallback format");
  {
    const valid   = "Not covered in current Finance policies. Please contact Finance Manager.";
    const hrValid = "Not covered in current HR policies. Please contact HR Manager.";
    const invalid = "I don't know about Finance policies.";
    const noOwner = "Not covered in current Finance policies.";

    assert("Finance not-covered string matches pattern",
           NOT_COVERED_RE.test(valid),
           `pattern: ${NOT_COVERED_RE.source}`);

    assert("HR not-covered string matches pattern",
           NOT_COVERED_RE.test(hrValid),
           `pattern: ${NOT_COVERED_RE.source}`);

    assert("free-form refusal does NOT match pattern",
           !NOT_COVERED_RE.test(invalid),
           `unexpected match for: "${invalid}"`);

    assert("string without 'Please contact <owner>' does NOT match",
           !NOT_COVERED_RE.test(noOwner),
           `unexpected match for: "${noOwner}"`);
  }

  // ── cleanup ───────────────────────────────────────────────────────────────
  await cleanupTestData();

  // ── summary ───────────────────────────────────────────────────────────────
  console.log(`\n${"─".repeat(52)}`);
  console.log(`Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runTests().catch(err => {
  console.error("Test runner error:", err);
  process.exit(1);
});
