// ─── WP: feedback / issue report button + modal ───────────────────────────
// self-host patch: mirrors recollective's "Found a problem?" modal (same
// layout, categories and diagnostics checkbox) but files issues in the
// WatchCove repo via the server-side /feedback endpoint, so the GitHub token
// never reaches the browser. Panel/chip styling follows recollective's box
// design language; accent colors come from the active theme palette.
import React, { useState } from "react";
import { ActionIcon } from "@mantine/core";
import { IconBug } from "@tabler/icons-react";
import { WP_THEMES, useWpTheme } from "../../utils/themes";
import styles from "./FeedbackButton.module.css";

const CATEGORIES = [
  { value: "bug", label: "Bug" },
  { value: "visual", label: "Something looks wrong" },
  { value: "feature", label: "Feature idea" },
];

type Result = { status: string; issue_number?: number };

const FeedbackModal = ({ onClose }: { onClose: () => void }) => {
  const { themeName } = useWpTheme();
  const palette = WP_THEMES[themeName] ?? WP_THEMES.emerald;
  const [category, setCategory] = useState("bug");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [attachDiagnostics, setAttachDiagnostics] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  function buildDiagnostics() {
    return {
      page: window.location.pathname + window.location.search,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      user_agent: navigator.userAgent,
      theme: themeName,
    };
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          title: title.trim(),
          details: details.trim(),
          diagnostics: attachDiagnostics ? buildDiagnostics() : undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "could not send the report");
      }
      setResult(data as Result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "could not send the report");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={styles.overlay}
      style={
        {
          "--wp-accent": palette.primary,
          "--wp-accent-deep": palette.secondary,
        } as React.CSSProperties
      }
      onClick={() => !busy && onClose()}
    >
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        {result ? (
          <>
            <h2>Thanks!</h2>
            <p className={styles.muted}>
              {result.status === "filed" && result.issue_number
                ? `Your report was filed as issue #${result.issue_number}.`
                : "Your report was received."}
            </p>
            <div className={styles.actions}>
              <button type="button" className={styles.btn} onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>Found a problem?</h2>
            {error && <p className={styles.error}>{error}</p>}
            <form onSubmit={submit}>
              <div className={styles.pills}>
                {CATEGORIES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`${styles.pill} ${category === option.value ? styles.pillActive : ""}`}
                    onClick={() => setCategory(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                placeholder="Short summary"
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
                className={styles.summary}
                autoFocus
              />
              <textarea
                placeholder="What happened? What did you expect?"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                className={styles.details}
              />
              <label className={styles.diagnostics}>
                <input
                  type="checkbox"
                  checked={attachDiagnostics}
                  onChange={(e) => setAttachDiagnostics(e.target.checked)}
                />
                Attach diagnostics (current page, browser, window size)
              </label>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnGhost}`}
                  disabled={busy}
                  onClick={onClose}
                >
                  Cancel
                </button>
                <button type="submit" className={styles.btn} disabled={busy || !title.trim()}>
                  {busy ? "Sending..." : "Send"}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};

export const FeedbackButton = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionIcon size="36px" color="red" title="Report a problem" onClick={() => setOpen(true)}>
        <IconBug />
      </ActionIcon>
      {open && <FeedbackModal onClose={() => setOpen(false)} />}
    </>
  );
};
