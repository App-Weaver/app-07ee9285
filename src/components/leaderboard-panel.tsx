"use client";

import { useCallback, useEffect, useState } from "react";
import { Award, Check, RefreshCw, Trophy } from "lucide-react";
import { getLocalDateKey } from "@/lib/date-key";
import type { MetaProgress } from "@/lib/poker/types";

interface LeaderboardEntry {
  rank: number;
  playerKey: string;
  displayName: string;
  score: number;
  handsWon: number;
  bestPot: number;
  variantsMastered: number;
}

interface LeaderboardPanelProps {
  displayName: string;
  signedIn: boolean;
  guestId: string;
  meta: MetaProgress;
  onSaveDisplayName: (newName: string) => Promise<void>;
}

export function LeaderboardPanel({
  displayName,
  signedIn,
  guestId,
  meta,
  onSaveDisplayName,
}: LeaderboardPanelProps) {
  const [mode, setMode] = useState<"all_time" | "daily">("all_time");
  const [dateKey, setDateKey] = useState(() => getLocalDateKey());
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(false);

  const [nameDraft, setNameDraft] = useState<{ base: string; value: string }>({
    base: displayName,
    value: displayName,
  });
  const nameInput = nameDraft.base === displayName ? nameDraft.value : displayName;
  const setNameInput = (value: string) => setNameDraft({ base: displayName, value });
  const [savingName, setSavingName] = useState(false);
  const [nameStatus, setNameStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<string | null>(null);

  const fetchBoard = useCallback(async () => {
    setLoading(true);
    try {
      const localToday = getLocalDateKey();
      setDateKey(localToday);
      const res = await fetch(
        `/api/leaderboard?mode=${mode}&dateKey=${encodeURIComponent(localToday)}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        configured: boolean;
        entries: LeaderboardEntry[];
      };
      setConfigured(data.configured);
      setEntries(data.entries ?? []);
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchBoard();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchBoard]);

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed.length > 24) {
      setNameStatus("Name must be 1–24 characters.");
      return;
    }
    setSavingName(true);
    setNameStatus(null);
    try {
      await onSaveDisplayName(trimmed);
      setNameStatus("Display name saved and synced to leaderboard!");
      void fetchBoard();
    } catch {
      setNameStatus("Saved locally (database offline).");
    } finally {
      setSavingName(false);
    }
  }

  async function handleSubmitScore() {
    setSubmitting(true);
    setSubmitStatus(null);
    try {
      const localToday = getLocalDateKey();
      const scoreToSubmit =
        mode === "daily"
          ? meta.dailyBestScoreByDate[localToday] ?? meta.bankroll
          : meta.highestBankroll;
      const res = await fetch("/api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          dateKey: localToday,
          score: scoreToSubmit,
          handsWon: meta.handsWon,
          bestPot: meta.biggestPotWon,
          variantsMastered: meta.variantsWon.length,
          displayName: nameInput.trim() || displayName,
          guestId,
        }),
      });
      if (res.ok) {
        setSubmitStatus(`Submitted $${scoreToSubmit.toLocaleString()} to ${mode === "daily" ? "Daily" : "All-Time"} board!`);
        await fetchBoard();
      } else {
        setSubmitStatus("Could not submit score right now.");
      }
    } catch {
      setSubmitStatus("Network error submitting score.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label="Leaderboard and display name"
      className="flex flex-col gap-4 rounded-2xl border border-emerald-700/40 bg-slate-950/90 p-4 shadow-xl"
    >
      {/* Display Name Editor (works for both Guests and Signed-In Users) */}
      <form
        onSubmit={(e) => void handleSaveName(e)}
        className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-900/80 p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="player-display-name" className="text-xs font-extrabold tracking-wider text-amber-300 uppercase">
            {signedIn ? "Account Display Name" : "Guest Display Name (No Login Required)"}
          </label>
          <span className="text-[11px] text-slate-400">1–24 characters</span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="player-display-name"
            type="text"
            maxLength={24}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Enter your table name"
            className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm font-semibold text-white focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/50"
          />
          <button
            type="submit"
            disabled={savingName}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            {savingName ? "Saving…" : "Save Name"}
          </button>
        </div>
        {nameStatus && (
          <p role="status" className="text-xs font-semibold text-emerald-300">
            {nameStatus}
          </p>
        )}
      </form>

      {/* Mode tabs + Submit Score */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setMode("all_time")}
            className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              mode === "all_time"
                ? "bg-amber-400 text-slate-950"
                : "text-slate-300 hover:text-white"
            }`}
          >
            All-Time Bankroll
          </button>
          <button
            type="button"
            onClick={() => setMode("daily")}
            className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              mode === "daily"
                ? "bg-amber-400 text-slate-950"
                : "text-slate-300 hover:text-white"
            }`}
          >
            Daily ({dateKey})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmitScore()}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
            {submitting ? "Posting…" : "Post My Score"}
          </button>
          <button
            type="button"
            onClick={() => void fetchBoard()}
            aria-label="Refresh leaderboard"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {submitStatus && (
        <p role="status" className="text-xs font-semibold text-emerald-300">
          {submitStatus}
        </p>
      )}

      {!configured ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200">
          Leaderboard database is not connected yet (`DATABASE_URL` unset). Once configured in
          Vercel, guest and signed-in scores persist automatically.
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center text-xs text-slate-400">
          No scores posted yet for this board. Play a hand and tap <strong>Post My Score</strong>!
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900/90 text-[11px] font-bold tracking-wider text-slate-400 uppercase">
              <tr>
                <th className="px-3 py-2.5">#</th>
                <th className="px-3 py-2.5">Player</th>
                <th className="px-3 py-2.5 text-right">Bankroll</th>
                <th className="px-3 py-2.5 text-right">Wins</th>
                <th className="px-3 py-2.5 text-right">Variants</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-slate-950/60">
              {entries.map((entry) => (
                <tr key={`${entry.playerKey}-${entry.rank}`} className="hover:bg-slate-900/50">
                  <td className="px-3 py-2.5 font-extrabold text-amber-300">
                    {entry.rank <= 3 ? (
                      <span className="inline-flex items-center gap-1">
                        <Award className="h-3.5 w-3.5" aria-hidden="true" />
                        {entry.rank}
                      </span>
                    ) : (
                      entry.rank
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-bold text-white">{entry.displayName}</td>
                  <td className="px-3 py-2.5 text-right font-mono font-extrabold text-emerald-300">
                    ${entry.score.toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">{entry.handsWon}</td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {entry.variantsMastered}/15
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
