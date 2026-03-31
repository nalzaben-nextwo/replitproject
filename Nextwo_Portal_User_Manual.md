# Nextwo Company Portal — User Manual
**Version 1.0 | March 2026 | Internal Use Only**

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [User Roles & Access Levels](#2-user-roles--access-levels)
3. [Getting Started — Login & Registration](#3-getting-started--login--registration)
4. [Navigation](#4-navigation)
5. [HR Dashboard (Home)](#5-hr-dashboard-home)
6. [HR KPIs — Data Entry & Management](#6-hr-kpis--data-entry--management)
7. [Policies & Procedures](#7-policies--procedures)
8. [AI Oracle (Chat Assistant)](#8-ai-oracle-chat-assistant)
9. [Daily Spin](#9-daily-spin)
10. [Loot Shop](#10-loot-shop)
11. [Users Management](#11-users-management)
12. [Departments Management](#12-departments-management)
13. [Activity Log](#13-activity-log)
14. [RPG Profile & Character System](#14-rpg-profile--character-system)
15. [Default Credentials (Development)](#15-default-credentials-development)

---

## 1. System Overview

The **Nextwo Company Portal** is an internal HR KPI tracking and company management platform. It combines a professional HR operations dashboard with gamification features to keep the team engaged.

**Core capabilities:**
- Track and report on 7 HR KPIs across yearly quarters
- View an overall HR performance score with health tiers
- Manage and publish company policy documents
- Administer users (create, edit, assign roles and positions)
- Manage organizational departments
- Chat with an AI assistant for company-related queries
- Earn XP, gold, and level up through daily engagement features (Spin & Shop)

---

## 2. User Roles & Access Levels

The portal has three role tiers. Each role sees a different set of navigation items and has different permissions.

| Feature | Employee | Manager | Super Admin |
|---|---|---|---|
| HR Dashboard | ✅ View | ✅ View | ✅ View |
| HR KPIs | ❌ | ✅ Full CRUD | ✅ Full CRUD |
| Policies | ✅ View | ✅ View + CRUD | ✅ View + CRUD |
| AI Oracle | ✅ | ✅ | ✅ |
| Daily Spin | ✅ | ✅ | ✅ |
| Loot Shop | ✅ | ✅ | ✅ |
| Users | ❌ | ✅ Manage | ✅ Manage |
| Departments | ❌ | ❌ | ✅ Manage |
| Activity Log | ❌ | ❌ | ✅ View |

> **Role definitions:**
> - **EMPLOYEE** — standard staff member, read-only access to shared content
> - **MANAGER** — HR Manager or department head, manages KPI data, users, and policies
> - **SUPER_ADMIN** — full system access including departments and audit logs

---

## 3. Getting Started — Login & Registration

### Logging In
1. Navigate to the portal URL.
2. Enter your **email** and **password**.
3. Click **Sign In**.
4. You are redirected to the HR Dashboard.

### Registering a New Account
1. Click **Create Account** on the login screen.
2. Fill in your name, email, and password.
3. Submit the form.
4. If email verification is enabled, check your inbox for a verification link and open the **Verify** page to confirm your account.

> New accounts are created with the **EMPLOYEE** role by default. A Manager or Super Admin must upgrade the role if needed.

### Logging Out
Click the **Sign Out** button (arrow icon) at the bottom of the left sidebar navigation.

---

## 4. Navigation

The portal uses a **fixed left sidebar** for navigation. Items are shown based on your role.

| Icon | Label | Who Sees It | Description |
|---|---|---|---|
| 🏠 | Dashboard | Everyone | HR performance overview |
| 📊 | HR KPIs | Manager + Admin | KPI data entry and management |
| 📋 | Policies | Everyone | Policy & procedures library |
| 🔮 | AI Oracle | Everyone | AI chat assistant |
| 🎰 | Daily Spin | Everyone | Daily reward spin wheel |
| 🛒 | Loot Shop | Everyone | Spend gold on cosmetic items |
| 👥 | Users | Manager + Admin | User management |
| 🏢 | Departments | Super Admin only | Department management |
| 📝 | Activity Log | Super Admin only | System audit trail |

The **sidebar header** shows your avatar, name, level, XP bar, and gold balance. Click the avatar area to open the character customization panel.

---

## 5. HR Dashboard (Home)

**Route:** `/`
**Access:** All authenticated users

The Dashboard is the central command center for HR performance. It loads automatically after login.

### 5.1 Year & Quarter Selectors
- At the top of the page, select the **Year** (e.g. 2025, 2026) and **Quarter** (Q1–Q4) you want to view.
- All cards and scores update instantly to reflect the selected period.

### 5.2 Overall Weighted Score Gauge
- A large circular gauge at the top shows the **overall HR weighted score** for the selected period as a percentage.
- The score is a weighted average of all 7 KPIs (see weights below).
- The gauge is color-coded by **health tier**:

| Tier | Score Range | Color |
|---|---|---|
| 🌟 Legendary | ≥ 120% | Gold |
| ✅ On Target | 90–119% | Green |
| ⚠️ At Risk | 70–89% | Orange |
| 🔴 Critical | < 70% | Red |
| — | No Data | Grey |

- Below the gauge, summary stats show the **opening cohort size** and **leadership count** for context.

### 5.3 KPI Score Cards
Seven cards are displayed — one per KPI. Each card shows:
- KPI code and name (e.g. HR1 — Existing Employee Retention)
- A mini circular gauge with the quarterly score percentage
- The health tier label and color
- The KPI weight in the overall score
- The quarter-specific target (e.g. Q1 ≥ 97%)
- YTD (Year-to-Date) average score across completed quarters

### 5.4 KPI Quick Reference Table
Below the cards, a reference table summarizes all 7 KPIs:
- Code, name, weight
- Quarterly targets for Q1 through Q4
- Formula description

### 5.5 Navigation to KPI Data Entry
Managers and Admins see a link button that takes them directly to the **HR KPIs data entry page** to enter or update the data driving the dashboard.

---

## 6. HR KPIs — Data Entry & Management

**Route:** `/hr-kpis`
**Access:** Manager, Super Admin

This page is the full data entry workspace for all 7 HR KPIs. It is organized into three tabs.

### 6.1 Tabs Overview

| Tab | Purpose |
|---|---|
| **KPI Data** | Enter quarterly values for HR1–HR7 |
| **Setup** | Define the annual cohort, leaders, and clients |
| **Timesheet** | Enter monthly HR5 timesheet data per client |

At the top of the page, select the **Year** and **Quarter** before entering data.

---

### 6.2 Setup Tab

Before entering KPI data for a new year, configure the annual setup:

- **Cohort Size** — The number of employees at the start of the year (the "opening headcount"). This is the denominator for HR1.
- **Leadership Count** — Number of critical leaders identified at the start of the year. Used for HR4.
- **Leadership Names** — Optional list of individual leader names (one per line).
- **Clients** — List of client names (one per line) used in the HR5 timesheet. These pre-populate the Timesheet tab.

Click **Save Setup** to persist changes. Setup data is annual — changes apply to all quarters of the selected year.

---

### 6.3 KPI Data Tab — Entering Values

Each KPI appears as an **accordion card**. Click the card to expand it and enter data.

- A **"✓ Data Entered"** badge appears on the card header when saved data already exists for that KPI and quarter.
- After entering values, click **Save KPI Data** to persist.
- If data already exists, a **"Clear Data"** button appears. Click it, then confirm inline to erase all values for that KPI + quarter.

#### HR1 — Existing Employee Retention (Weight: 30%)
Measures how well the organization retains existing employees.

| Field | Description |
|---|---|
| Approved Non-HR Exclusions | Headcount departures outside HR's control (e.g. project end, board decisions) |
| Voluntary Resignations | Number of employees who resigned voluntarily |

**Formula:** `(Cohort − Exclusions − Resignations) / (Cohort − Exclusions)`
**Quarterly targets:** Q1 ≥ 97%, Q2 ≥ 95%, Q3 ≥ 92%, Q4 ≥ 90%

#### HR2 — New Employee Retention (Post-Probation) (Weight: 15%)
Measures retention of new hires after they pass probation.

| Field | Description |
|---|---|
| Mark as N/A | Check this if no employees passed probation in the quarter (e.g. Q1 when no one has completed probation yet) |
| Employees Who Passed Probation | Total headcount that completed probation this quarter |
| Left After Probation | Of those who passed, how many subsequently left |

**Formula:** `(Passed − Left After) / Passed`
**Targets:** Q2 ≥ 95%, Q3 ≥ 92%, Q4 ≥ 90% (N/A in Q1)

#### HR3 — Resignation Notification SLA (Weight: 10%)
Measures whether HR was notified of resignations within 2 hours.

| Field | Description |
|---|---|
| Total Resignations This Quarter | All voluntary resignations received |
| Notified HRBP Within 2 Hours | How many of those were escalated on time |

**Formula:** `Notified / Total` (If total = 0, score = 100%)
**Target:** 100%

#### HR4 — Leadership Retention (Weight: 10%)
Measures whether all critical leaders are still in place at quarter end.

| Field | Description |
|---|---|
| Leaders Still Retained | Number of critical leaders still in role at end of quarter |

**Formula:** `Retained / Leadership Count (from Setup)`
**Target:** 100%

#### HR5 — Timesheet Submission to Finance (Weight: 10%)
This KPI is calculated from the **Timesheet tab** — no direct fields on this card. The accordion expands to show a summary note directing you to the Timesheet tab.

**Formula:** Combined score: 70% weight on on-time submission + 30% weight on error-free submission, aggregated across all months in the quarter.

#### HR6 — Employee Engagement Survey (Weight: 10%)
Tracks deployment and response rate of the bi-annual engagement survey.

| Field | Description |
|---|---|
| Mark as N/A | Check for Q1 and Q3 (survey is H1 and H2 only) |
| Survey Deployed | Toggle: Yes or No |
| Total Employees Surveyed | Headcount included in the survey |
| Responses Received | Number of completed responses |
| Action Plan Submitted | Toggle: Yes or No |

**Target:** ≥ 70% response rate, deployed, and action plan submitted.
**Active quarters:** Q2 (H1 survey) and Q4 (H2 survey)

#### HR7 — HR Process Documentation & Audit Compliance (Weight: 15%)
Tracks how many HR processes are formally documented and the result of the internal audit.

| Field | Description |
|---|---|
| Documented Processes | Number of HR processes with complete, approved documentation |
| Total Audit Findings | Number of findings raised in the internal audit |
| Findings Closed On Time | How many were resolved within the deadline |
| Audit Rating | Dropdown: Effective (1.0), Satisfactory (0.7), Needs Improvement (0.3) |

**Targets:** Q1 = 5 docs (audit N/A); Q2–Q4 = 9 docs + audit result

---

### 6.4 Timesheet Tab (HR5 Data)

This tab manages monthly timesheet data per client — the raw data that feeds the HR5 KPI score.

#### Adding a Client
1. Type the client name in the **"Add client name…"** field.
2. Press Enter or click **+ Add Client**.
3. The client appears as its own collapsible table below.

> Clients listed in Setup are pre-populated here automatically.

#### Entering Monthly Data
Each client has a table with 12 rows (Jan–Dec). For each month, enter:

| Column | Description |
|---|---|
| Due | Total timesheets due to Finance that month |
| On Time | How many were submitted by the 3rd of the month |
| No Errors | How many were submitted with zero errors |

#### Saving
Click **Save All Timesheets** at the bottom to persist all changes across all clients at once.

#### Removing a Client
Each client card has a **🗑️ Remove** button in the header. If the client has already been saved to the database, a confirmation prompt appears before deletion. This removes all monthly timesheet rows for that client in the selected year.

---

## 7. Policies & Procedures

**Route:** `/policies`
**Access:** View — Everyone | Create/Edit/Delete — Manager, Super Admin

The Policies page is the official document library for all company policies and procedures.

### 7.1 Layout
- **Left sidebar** — lists all policies grouped by category (e.g. HR, Sales, Account Management). Each entry shows the policy title and document ID.
- **Right panel** — displays the full content of the selected policy.

### 7.2 Viewing a Policy
Click any policy in the sidebar to load it in the viewer panel. The viewer shows:
- Policy title, document ID, effective date, owner, version, and category
- All content sections in order. Sections are either:
  - **Plain text** — a title and a body paragraph
  - **Bullet subsections** — a title with multiple sub-items, each having a heading and a body

### 7.3 Adding a Policy (Manager/Admin)
1. Click the **+ Add Policy** button (top right).
2. Fill in the metadata:
   - **Title** (required)
   - **Document ID** (e.g. `POL-HR-002`)
   - **Category** (e.g. `HR`, `Sales`, `Finance`)
   - **Version** (e.g. `1.0`)
   - **Effective Date** (free text, e.g. `January 2026`)
   - **Owner / Responsible Party** (e.g. `HR Manager`)
3. Add content sections using the **Section Editor**:
   - Click **+ Add Section**
   - Enter a section title
   - By default the section is **Plain Text** — type the body text in the textarea
   - Click **Plain Text** to toggle to **Has Bullet Points** mode, then add sub-items (each with a heading and body)
   - Use the **↑ / ↓** arrows to reorder sections
   - Click the **×** to delete a section
4. Click **Create Policy** to save.

### 7.4 Editing a Policy (Manager/Admin)
- Hover over any policy in the sidebar — Edit (✏️) and Delete (🗑️) buttons appear
- Or, with the policy open in the viewer, click **Edit Policy** in the top-right actions bar
- The same modal opens pre-filled with the existing content
- Make changes and click **Save Changes**

### 7.5 Deleting a Policy (Manager/Admin)
- Hover over the policy in the sidebar and click 🗑️, or click **Delete** in the viewer header
- A confirmation dialog appears asking you to confirm permanent deletion
- Click **Delete** to confirm, or **Cancel** to abort

### 7.6 Pre-loaded Policies
The system comes seeded with three built-in policies:
1. **HR Operations Policy & Procedures** (POL-HR-001) — HR role, KPI framework, scoring methodology, governance
2. **Sales Policy and Procedures** (POL-SALES-001) — Sales hierarchy, pricing authority matrix, pipeline stages, S1–S5 KPIs
3. **Account Management Policy & Procedures** (POL-AM-001) — AM hierarchy, green/red communication paths, 6 pillars, AM1–AM9 KPIs

---

## 8. AI Oracle (Chat Assistant)

**Route:** `/chat`
**Access:** All authenticated users

The AI Oracle is an integrated chat interface powered by an AI language model.

### How to Use
1. Type your question in the message input at the bottom.
2. Press **Enter** or click the **Send** button.
3. The AI responds in the chat window above.

### What You Can Ask
- Questions about HR policies and procedures
- KPI definitions, formulas, or targets
- General HR best practices
- Anything related to the company's operations

> The AI Oracle does not have access to live data in your database (KPI scores, user lists, etc.). For real-time data, use the Dashboard and HR KPIs pages.

---

## 9. Daily Spin

**Route:** `/spin`
**Access:** All authenticated users

The Daily Spin is a once-per-day reward mechanic. Spinning the wheel awards gold coins and XP.

### How to Use
1. Navigate to **Daily Spin** from the sidebar.
2. Click the **Spin** button.
3. The wheel animates and lands on a reward.
4. Gold and/or XP is credited to your account instantly.

> You can only spin **once per day**. If you have already spun today, the button will be disabled until midnight.

---

## 10. Loot Shop

**Route:** `/shop`
**Access:** All authenticated users

The Loot Shop lets you spend gold coins earned from spins and other activities on cosmetic rewards.

### How to Use
1. Navigate to **Loot Shop** in the sidebar.
2. Browse available items.
3. Click an item to purchase it if you have enough gold.
4. Your gold balance (shown in the sidebar) updates immediately.

> Items are cosmetic only and do not affect system permissions or KPI data.

---

## 11. Users Management

**Route:** `/users`
**Access:** Manager, Super Admin

The Users page lets authorized staff view, create, edit, and manage user accounts.

### 11.1 User Table
The table displays all registered users with:
- Avatar emoji and name
- Email address
- Position / Job Title (the role they hold in the company, e.g. "HR Business Partner")
- System Role (EMPLOYEE / MANAGER / SUPER_ADMIN)
- Department assignment
- Account status

### 11.2 Creating a New User
1. Click **+ New User** (top right).
2. Fill in the form:
   - **Name** and **Email** (required)
   - **Password** (required for new accounts)
   - **Role** — EMPLOYEE, MANAGER, or SUPER_ADMIN
   - **Department** — select from existing departments
   - **Position** — job title or position description (e.g. "Key Account Manager")
3. Click **Create User**.

### 11.3 Editing a User
1. Click the **edit icon** on any user row.
2. The edit modal has tabs:
   - **Profile** — update name, email, department
   - **Role** — change system role
   - **Position** — update job title / position description
3. Click **Save** to apply changes.

### 11.4 Deleting a User
- Click the **delete icon** on a user row.
- Confirm the deletion in the prompt.
- The user account is permanently removed.

> A Super Admin cannot be deleted by a Manager. You cannot delete your own account while logged in.

---

## 12. Departments Management

**Route:** `/departments`
**Access:** Super Admin only

This page manages the organizational units (departments) that users are assigned to.

### Creating a Department
1. Click **+ Add Department**.
2. Enter the department name and any optional description.
3. Click **Save**.

### Editing a Department
- Click the edit button on any department card.
- Update the name or description and save.

### Deleting a Department
- Click the delete button.
- Confirm the action.
- Users assigned to the deleted department will have their department field cleared.

---

## 13. Activity Log

**Route:** `/activity-log`
**Access:** Super Admin only

The Activity Log is the system audit trail. Every significant action taken in the portal (logins, data changes, user modifications, etc.) is recorded here for compliance and review purposes.

### What It Shows
- Timestamp of each event
- The user who performed the action
- The type of action (e.g. LOGIN, USER_UPDATED, KPI_SAVED)
- Details of what changed

### Filtering
Use the search/filter bar at the top to narrow down events by date, user, or action type.

---

## 14. RPG Profile & Character System

Every user has an RPG character profile displayed in the sidebar. This system is entirely cosmetic and does not affect any business data.

### Character Stats
| Stat | Description |
|---|---|
| **Level** | Increases as you earn XP |
| **XP** | Earned through daily spins and other activities. Progress bar shows XP toward the next level. Each level requires `level × 200` XP. |
| **Gold** | Earned from daily spins, spent in the Loot Shop |

### Character Customization
Click your **avatar** in the sidebar to open the Character Selector panel.

#### Avatar
Choose from a set of emoji-based avatars to represent your character.

#### Skin / Theme
Choose a visual skin that changes your sidebar gradient and accent color:

| Skin | Colors |
|---|---|
| Shadow | Dark navy / blue |
| Fire | Red / orange |
| Ice | Sky blue / light blue |
| Nature | Forest green / mint |
| Gold | Brown / amber / yellow |
| Royal | Purple / violet |
| Storm | Deep blue / cornflower |
| Void | Slate / charcoal |

Skin choices are saved to your profile and persist across sessions.

---

## 15. Default Credentials (Development)

> These credentials are for the development and testing environment only. **Change them before any production deployment.**

| Account Type | Email | Password | Role |
|---|---|---|---|
| Super Admin | `admin@company.com` | `admin123` | SUPER_ADMIN |
| Manager | *(register or create via Users page)* | `manager123` | MANAGER |
| Employee | *(register or create via Users page)* | `employee123` | EMPLOYEE |

---

## Appendix A — HR KPI Weights Summary

| KPI | Name | Weight | Measured |
|---|---|---|---|
| HR1 | Existing Employee Retention | 30% | All quarters |
| HR2 | New Employee Retention (Post-Probation) | 15% | Q2–Q4 (N/A Q1) |
| HR3 | Resignation Notification SLA | 10% | All quarters |
| HR4 | Leadership Retention | 10% | All quarters |
| HR5 | Timesheet Submission to Finance | 10% | All quarters |
| HR6 | Employee Engagement Survey | 10% | Q2 & Q4 only |
| HR7 | HR Process Doc & Audit Compliance | 15% | All quarters |

**Total weight: 100%**

## Appendix B — Health Tier Thresholds

| Tier | Score | What It Means |
|---|---|---|
| 🌟 Legendary | ≥ 120% | Significantly exceeding target |
| ✅ On Target | 90–119% | Meeting or closely tracking target |
| ⚠️ At Risk | 70–89% | Below target, action required |
| 🔴 Critical | < 70% | Well below target, immediate attention needed |
| — | No Data | No KPI data entered for this period |

> Scores above 100% mean the actual result exceeded the quarterly target. Scores are capped at 150% for display purposes.

---

*Document prepared for internal use. Nextwo Portal — March 2026.*
