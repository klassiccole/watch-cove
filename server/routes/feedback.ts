import { Router } from "express";

// ─── WP: feedback → GitHub issues ─────────────────────────────────────
// self-host patch: files user reports from the "Found a problem?" modal as
// GitHub issues using a server-side token (never exposed to clients).
// Mirrors recollective's feedback router: same categories, same issue format.
const GITHUB_FEEDBACK_REPO = process.env.GITHUB_FEEDBACK_REPO || "";
const GITHUB_FEEDBACK_TOKEN = process.env.GITHUB_FEEDBACK_TOKEN || "";
const FEEDBACK_CATEGORIES = new Set(["bug", "visual", "feature"]);

// Crude per-IP rate limit (no DB here): one submission per IP per 30s
const feedbackLastSeen = new Map<string, number>();
const FEEDBACK_COOLDOWN_MS = 30_000;

function buildFeedbackBody(
  details: string,
  diagnostics: Record<string, unknown> | undefined,
): string {
  const parts = [details.trim() || "(no details provided)"];
  if (diagnostics && Object.keys(diagnostics).length > 0) {
    const lines = Object.entries(diagnostics)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `- \`${key}\`: ${value}`)
      .join("\n");
    parts.push(`**Diagnostics**\n${lines}`);
  }
  parts.push("_Submitted from the WatchCove feedback form_");
  return parts.join("\n\n");
}

export const feedbackRouter = Router();

feedbackRouter.post("/feedback", async (req, res) => {
  if (!GITHUB_FEEDBACK_REPO || !GITHUB_FEEDBACK_TOKEN) {
    res.status(503).json({ error: "feedback not configured" });
    return;
  }
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const last = feedbackLastSeen.get(ip) ?? 0;
  if (now - last < FEEDBACK_COOLDOWN_MS) {
    res.status(429).json({ error: "please wait a moment before submitting again" });
    return;
  }
  const category = String(req.body?.category ?? "");
  if (!FEEDBACK_CATEGORIES.has(category)) {
    res.status(400).json({ error: "unknown feedback category" });
    return;
  }
  const title = String(req.body?.title ?? "").trim().slice(0, 120);
  if (!title) {
    res.status(400).json({ error: "a short summary is required" });
    return;
  }
  const details = String(req.body?.details ?? "").slice(0, 5000);
  const diagnostics =
    req.body?.diagnostics && typeof req.body.diagnostics === "object"
      ? (req.body.diagnostics as Record<string, unknown>)
      : undefined;
  feedbackLastSeen.set(ip, now);
  try {
    const response = await fetch(`https://api.github.com/repos/${GITHUB_FEEDBACK_REPO}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GITHUB_FEEDBACK_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: `[feedback] ${category}: ${title}`,
        body: buildFeedbackBody(details, diagnostics),
      }),
    });
    if (!response.ok) {
      console.log(`feedback filing failed: ${response.status} ${await response.text()}`);
      res.status(502).json({ error: "could not file the report, please try again" });
      return;
    }
    const data = (await response.json()) as { number?: number };
    res.json({ status: "filed", issue_number: data.number });
  } catch (e) {
    console.log(`feedback filing error: ${e}`);
    res.status(502).json({ error: "could not file the report, please try again" });
  }
});
