# ShipGuard — Atlassian Forge Deployment & Judge Distribution Guide

Follow these steps to deploy **ShipGuard** to your Atlassian Cloud developer site and generate the public Forge Installation Link required for your **Codegeist 2026** Devpost submission (deadline: **December 22, 2026 at 12:00 PM PST**).

---

## Step 1: Prerequisites (5 minutes)

1. **Free Atlassian Cloud Developer Site:**
   - Sign up at [https://developer.atlassian.com/cloud/](https://developer.atlassian.com/cloud/) and provision a free developer site with **Jira Cloud**, **Confluence Cloud**, and **Atlassian Rovo** enabled.
2. **Atlassian API Token:**
   - Create an API token at [https://id.atlassian.com/manage-profile/security/api-tokens](https://id.atlassian.com/manage-profile/security/api-tokens).
3. **Install Forge CLI globally:**
   ```bash
   npm install -g @forge/cli
   forge --version
   ```

---

## Step 2: Install Dependencies & Register the App

From the `shipguard/` project root:

```bash
# Install Forge backend dependencies (@forge/api, @forge/kvs, @forge/resolver)
npm install

# Install & build the Custom UI React bundle into static/frontend/build
npm --prefix static/frontend install
npm run build

# Authenticate with your Atlassian account + API token
forge login

# Register a unique Forge App ID (automatically replaces the placeholder app.id in manifest.yml)
forge register "ShipGuard"
```

---

## Step 3: Validate, Deploy & Install on Jira + Confluence

```bash
# Validate manifest syntax against Atlassian's live Forge schema
forge lint

# Deploy the serverless functions, triggers, Rovo agent/skill/MCP, and Custom UI bundle
forge deploy -e production
```

Install ShipGuard on **both Jira and Confluence** on your developer site so all 3 UI surfaces and triggers are active:

```bash
# 1. Install into Jira (activates Project Page, Issue Panel, Triggers, Rovo Agent & MCP)
forge install -e production --product jira

# 2. Install into Confluence (activates ADR Impact Radar Macro & Confluence edit triggers)
forge install -e production --product confluence
```

*(Note: If deploying to `development` first while iterating, omit `-e production`, or deploy straight to `-e production` when preparing the Codegeist judge sharing link.)*

---

## Step 4: Verify Live Surfaces & Seed Realistic Demo Artifacts

1. Open any Jira project on your developer site → in the left sidebar click **ShipGuard Release Hub**.
2. On a brand-new Jira project, ShipGuard immediately loads its **Interactive Sandbox Scenario** (`Release v2.14.0`) with zero setup required.
3. Click **"Seed Real Site"** in the top-right toolbar to automatically provision **real linked Jira issues**, a real **Blocks** issue link, and **real Confluence pages** (ADR-014, Rollback Runbook, and Postmortem INC-88) right inside your live site!
4. Open any seeded Jira issue to inspect the **ShipGuard Context & Blast Radius** issue panel (`jira:issuePanel`).
5. Open the seeded Confluence **ADR-014** page, type `/ShipGuard` to insert the **ShipGuard ADR Impact Radar** macro (`confluence:macro`), edit the page, and watch the live `avi:confluence:updated:page` trigger fire a real SHA-256 drift alert!
6. Open **Atlassian Rovo Chat**, select **ShipGuard Release Officer**, and click one of the 3 built-in conversation starters (e.g., *"Is our upcoming release safe to ship right now?"*).

---

## Step 5: Generate Your Codegeist 2026 Judge Installation Link

Codegeist 2026 requires an accessible Forge installation link so judges can install and test your app on their evaluation site:

1. Ensure you deployed to the `production` environment:
   ```bash
   forge deploy -e production
   ```
2. Open the [Atlassian Developer Console](https://developer.atlassian.com/console/myapps/).
3. Select **ShipGuard** → navigate to **Distribution** in the left menu.
4. Click **Edit**, enable **Sharing**, fill out the short app description/privacy URL, and click **Save changes**.
5. Copy the generated **Installation Link** (`https://developer.atlassian.com/console/install/...`) and paste it into your Codegeist 2026 Devpost submission form!

---

## Optional: Connecting External IDE Agents via Atlassian MCP (`rovo:mcp`)

Because ShipGuard registers `rovo:mcp` (`shipguard-mcp`) with all 5 actions, external MCP-compatible coding tools (Cursor, Claude Code, Antigravity, Rovo Dev) connected to the Atlassian Remote MCP Server can invoke:
- `assess-release-confidence`
- `trace-issue-blast-radius`
- `check-adr-drift`
- `create-mitigation-task`
- `publish-readiness-report`

before opening a pull request!
