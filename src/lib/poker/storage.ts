"use client";

import { getLocalDateKey } from "@/lib/date-key";
import { DEFAULT_LOCAL_CPU_DIFFICULTIES, MAX_CPU_PLAYERS } from "./engine";
import type { CpuDifficulty, MetaProgress } from "./types";

const META_KEY = "hrp_meta_progress_v1";
const GUEST_ID_KEY = "hrp_guest_id_v1";
const GUEST_NAME_KEY = "hrp_guest_name_v1";
const CPU_CONFIG_KEY = "hrp_local_cpus_v1";

const VALID_DIFFICULTIES: CpuDifficulty[] = [
  "rookie",
  "casual",
  "tight",
  "tricky",
  "aggressive",
  "pro",
  "shark",
];

export function loadLocalCpuDifficulties(): CpuDifficulty[] {
  if (typeof window === "undefined") return [...DEFAULT_LOCAL_CPU_DIFFICULTIES];
  try {
    const raw = window.localStorage.getItem(CPU_CONFIG_KEY);
    if (!raw) return [...DEFAULT_LOCAL_CPU_DIFFICULTIES];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_LOCAL_CPU_DIFFICULTIES];
    const valid = parsed
      .filter((d): d is CpuDifficulty => typeof d === "string" && VALID_DIFFICULTIES.includes(d as CpuDifficulty))
      .slice(0, MAX_CPU_PLAYERS);
    return valid.length > 0 ? valid : [...DEFAULT_LOCAL_CPU_DIFFICULTIES];
  } catch {
    return [...DEFAULT_LOCAL_CPU_DIFFICULTIES];
  }
}

export function saveLocalCpuDifficulties(difficulties: CpuDifficulty[]): void {
  if (typeof window === "undefined") return;
  const clamped = difficulties.slice(0, MAX_CPU_PLAYERS);
  if (clamped.length === 0) return;
  try {
    window.localStorage.setItem(CPU_CONFIG_KEY, JSON.stringify(clamped));
  } catch {
    // Ignore storage quota errors
  }
}

export function getOrCreateGuestId(): string {
  if (typeof window === "undefined") return "ssr-guest";
  let existing = window.localStorage.getItem(GUEST_ID_KEY);
  if (!existing || existing.length < 8) {
    existing =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().replace(/-/g, "").slice(0, 20)
        : `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(GUEST_ID_KEY, existing);
  }
  return existing;
}

export function getStoredGuestName(): string {
  if (typeof window === "undefined") return "Player";
  return window.localStorage.getItem(GUEST_NAME_KEY) || "Player";
}

export function setStoredGuestName(name: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(GUEST_NAME_KEY, name);
}

export function defaultMetaProgress(): MetaProgress {
  return {
    bankroll: 1000,
    highestBankroll: 1000,
    handsPlayed: 0,
    handsWon: 0,
    biggestPotWon: 0,
    variantsPlayed: [],
    variantsWon: [],
    checkInDays: [getLocalDateKey()],
    dailyCompletedDates: [],
    dailyBestScoreByDate: {},
  };
}

export function loadMetaProgress(): MetaProgress {
  if (typeof window === "undefined") return defaultMetaProgress();
  try {
    const raw = window.localStorage.getItem(META_KEY);
    if (!raw) return defaultMetaProgress();
    const parsed = JSON.parse(raw) as Partial<MetaProgress>;
    const today = getLocalDateKey();
    const checkInDays = Array.isArray(parsed.checkInDays) ? parsed.checkInDays : [];
    const mergedDays = checkInDays.includes(today) ? checkInDays : [...checkInDays, today];
    return {
      bankroll:
        typeof parsed.bankroll === "number" && Number.isFinite(parsed.bankroll)
          ? Math.max(0, Math.floor(parsed.bankroll))
          : 1000,
      highestBankroll:
        typeof parsed.highestBankroll === "number" && Number.isFinite(parsed.highestBankroll)
          ? Math.max(1000, Math.floor(parsed.highestBankroll))
          : 1000,
      handsPlayed: typeof parsed.handsPlayed === "number" ? parsed.handsPlayed : 0,
      handsWon: typeof parsed.handsWon === "number" ? parsed.handsWon : 0,
      biggestPotWon: typeof parsed.biggestPotWon === "number" ? parsed.biggestPotWon : 0,
      variantsPlayed: Array.isArray(parsed.variantsPlayed) ? parsed.variantsPlayed : [],
      variantsWon: Array.isArray(parsed.variantsWon) ? parsed.variantsWon : [],
      checkInDays: mergedDays,
      dailyCompletedDates: Array.isArray(parsed.dailyCompletedDates)
        ? parsed.dailyCompletedDates
        : [],
      dailyBestScoreByDate:
        parsed.dailyBestScoreByDate && typeof parsed.dailyBestScoreByDate === "object"
          ? parsed.dailyBestScoreByDate
          : {},
    };
  } catch {
    return defaultMetaProgress();
  }
}

export function saveMetaProgress(meta: MetaProgress): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore quota errors
  }
}

export interface NextMilestone {
  label: string;
  current: number;
  target: number;
  percent: number;
}

/**
 * Computes the single closest upcoming Meta Loop milestone (unfinished momentum).
 */
export function getClosestMilestone(meta: MetaProgress): NextMilestone {
  const candidates: NextMilestone[] = [
    {
      label: "Play 5 Different Variants",
      current: Math.min(5, meta.variantsPlayed.length),
      target: 5,
      percent: Math.round((Math.min(5, meta.variantsPlayed.length) / 5) * 100),
    },
    {
      label: "Master All 15 Variants (Win 1 Hand Each)",
      current: Math.min(15, meta.variantsWon.length),
      target: 15,
      percent: Math.round((Math.min(15, meta.variantsWon.length) / 15) * 100),
    },
    {
      label: "Build a $2,500 Bankroll",
      current: Math.min(2500, meta.highestBankroll),
      target: 2500,
      percent: Math.round((Math.min(2500, meta.highestBankroll) / 2500) * 100),
    },
    {
      label: "Win 10 Hands",
      current: Math.min(10, meta.handsWon),
      target: 10,
      percent: Math.round((Math.min(10, meta.handsWon) / 10) * 100),
    },
    {
      label: "Win a $500+ Pot",
      current: Math.min(500, meta.biggestPotWon),
      target: 500,
      percent: Math.round((Math.min(500, meta.biggestPotWon) / 500) * 100),
    },
  ];

  const incomplete = candidates
    .filter((c) => c.current < c.target)
    .sort((a, b) => b.percent - a.percent);

  return (
    incomplete[0] ?? {
      label: "All Milestones Complete — House Legend!",
      current: 15,
      target: 15,
      percent: 100,
    }
  );
}
