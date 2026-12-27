#!/usr/bin/env node
// Workflow Failure Diagnostics (no auto-retry loops).
// Reads the failed step log, summarizes probable root cause and suggested fix via Gemini (falls back cleanly
// to the raw error tail if GEMINI_API_KEY is missing or fails), and opens/updates a GitHub Issue.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { callGeminiText, hasGeminiKey } from "./lib/gemini.mjs";

export async function summarizeFailureLog(logText, { workflow = "Workflow", runUrl = "", geminiFn = callGeminiText } = {}) {
  const tail = String(logText || "").slice(-8000).trim() || "(no log captured)";
  let diagnosis = "";
  if (geminiFn !== callGeminiText || hasGeminiKey()) {
    const res = await geminiFn({
      tier: "lite",
      prompt: `Workflow: ${workflow}\nRun: ${runUrl}\n\nError Log Tail:\n${tail}`,
      systemInstruction: [
        "You are a concise CI/CD failure diagnostician for The DoP Gazette (Node.js 22 static site + GitHub Actions).",
        "Given the failed workflow log, write a crisp markdown diagnosis with exactly three short sections:",
        "1. **Probable Root Cause** (1-2 sentences)",
        "2. **Affected File / Component**",
        "3. **Suggested Fix** (concrete, actionable steps)",
        "Keep the total response under 1500 characters.",
      ].join("\n"),
      temperature: 0.1,
      maxOutputTokens: 1024,
      quiet: true,
    });
    if (res.ok && res.text) diagnosis = res.text;
  }
  const body = [
    `Automated failure report for **${workflow}** (no automatic retry was triggered).`,
    runUrl ? `Run: ${runUrl}` : "",
    "",
    diagnosis || "*(Gemini summary unavailable — showing raw log tail below.)*",
    "",
    "<details><summary>Last log lines</summary>",
    "",
    "```text",
    tail.slice(-2500),
    "```",
    "</details>",
  ].filter((x) => x !== null).join("\n");
  return { title: `[Diagnostics] ${workflow}`, body, usedGemini: Boolean(diagnosis) };
}

export async function reportFailureIssue({
  workflow = process.env.DIAG_WORKFLOW || "Workflow",
  runUrl = process.env.DIAG_RUN_URL || "",
  logFile = process.env.DIAG_LOG_FILE || "",
  repo = process.env.GITHUB_REPOSITORY || "",
  token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "",
  fetchImpl = fetch,
  geminiFn = callGeminiText,
} = {}) {
  let logText = "";
  try { if (logFile && fs.existsSync(logFile)) logText = fs.readFileSync(logFile, "utf8"); } catch {}
  const { title, body, usedGemini } = await summarizeFailureLog(logText, { workflow, runUrl, geminiFn });
  console.log(`[diagnose-failure] Prepared diagnostics for "${workflow}" (gemini=${usedGemini})`);

  if (!repo || !token) {
    console.log("[diagnose-failure] GITHUB_REPOSITORY or GH_TOKEN not set; skipping GitHub Issue creation.");
    return { posted: false, title, body, usedGemini };
  }

  const headers = {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "content-type": "application/json",
    "user-agent": "DoPGazette-Diagnostics/1.0",
  };

  try {
    const listRes = await fetchImpl(`https://api.github.com/repos/${repo}/issues?state=open&per_page=50`, { headers, signal: AbortSignal.timeout(15000) });
    const issues = listRes.ok ? await listRes.json() : [];
    const existing = Array.isArray(issues) ? issues.find((i) => !i.pull_request && i.title === title) : null;
    if (existing) {
      await fetchImpl(`https://api.github.com/repos/${repo}/issues/${existing.number}/comments`, {
        method: "POST",
        headers,
        body: JSON.stringify({ body }),
        signal: AbortSignal.timeout(15000),
      });
      console.log(`[diagnose-failure] Updated existing issue #${existing.number}`);
      return { posted: true, updated: existing.number, title, body, usedGemini };
    }
    const createRes = await fetchImpl(`https://api.github.com/repos/${repo}/issues`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title, body }),
      signal: AbortSignal.timeout(15000),
    });
    const created = createRes.ok ? await createRes.json() : null;
    console.log(`[diagnose-failure] Opened issue #${created?.number || "?"}`);
    return { posted: Boolean(createRes.ok), created: created?.number || null, title, body, usedGemini };
  } catch (err) {
    console.warn("[diagnose-failure] Could not post GitHub Issue:", String(err?.message || err));
    return { posted: false, title, body, usedGemini };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await reportFailureIssue();
}
