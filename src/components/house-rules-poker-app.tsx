"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Calendar,
  Coins,
  FlaskConical,
  LogIn,
  SlidersHorizontal,
  Spade,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { SignOutButton } from "@/components/sign-out-button";
import { getLocalDateKey, getMsUntilLocalMidnight } from "@/lib/date-key";
import { createHubBridge } from "@/lib/hub-bridge";
import {
  isMuted,
  playAlertPing,
  playCardFlip,
  playChipClick,
  playFoldSwoosh,
  playWinFanfare,
  setMuted,
} from "@/lib/poker/audio";
import {
  applyBetAction,
  applyCardOfferAction,
  applyCardOfferRecipientBet,
  applyChooseFlipAction,
  applyCrossLineChoice,
  applyDealerCrossFlip,
  applyDrawAction,
  applyPassCardsAction,
  applyFlipToBeatAction,
  applyHereYouGoDecision,
  applyHereYouGoRecipientBet,
  applyPaidExtraAction,
  applyPurchaseCardAction,
  collectAntesAndDeal,
  CPU_PERSONAS,
  createSoloTable,
  DEFAULT_ANTE,
  handleTurnTimeout,
  MAX_CPU_PLAYERS,
  runCpuStep,
  selectDealerVariant,
  startNextHand,
  type BetAction,
} from "@/lib/poker/engine";
import {
  getOrCreateGuestId,
  getStoredGuestName,
  loadLocalCpuDifficulties,
  loadMetaProgress,
  saveLocalCpuDifficulties,
  saveMetaProgress,
  setStoredGuestName,
} from "@/lib/poker/storage";
import type { CpuDifficulty, CrossPosition, MetaProgress, TableState } from "@/lib/poker/types";
import { LeaderboardPanel } from "./leaderboard-panel";
import { PokerTable } from "./poker-table";
import { PrivateRoomPanel } from "./private-room-panel";
import { RulesViewer } from "./rules-drawer";

type ActiveTab = "solo" | "practice" | "daily" | "rooms" | "rules" | "leaderboard";

interface InitialUser {
  id: string;
  email: string;
  name: string;
}

interface HouseRulesPokerAppProps {
  initialUser?: InitialUser | null;
  initialTab?: ActiveTab;
}

export function HouseRulesPokerApp({
  initialUser = null,
  initialTab = "solo",
}: HouseRulesPokerAppProps) {
  const [tab, setTab] = useState<ActiveTab>(initialTab);
  const [muted, setMutedState] = useState(() => isMuted());
  const [guestId] = useState(() => getOrCreateGuestId());
  const [signedInUser, setSignedInUser] = useState<InitialUser | null>(initialUser);
  const [displayName, setDisplayName] = useState(
    () => initialUser?.name || getStoredGuestName(),
  );
  const [meta, setMeta] = useState<MetaProgress>(() => loadMetaProgress());
  const [localDateKey, setLocalDateKey] = useState(() => getLocalDateKey());
  const [rulesModalVariantId, setRulesModalVariantId] = useState<string | null>(null);
  const [rulesPageVariantId, setRulesPageVariantId] = useState("texas-holdem");
  const [shakeTrigger, setShakeTrigger] = useState(0);
  const [comboStep, setComboStep] = useState(0);
  const [cpuDifficulties, setCpuDifficulties] = useState<CpuDifficulty[]>(() =>
    loadLocalCpuDifficulties(),
  );
  const [showCpuSetup, setShowCpuSetup] = useState(false);

  const [soloState, setSoloState] = useState<TableState>(() =>
    createSoloTable(initialUser?.name || "Player", 1000, {
      cpuDifficulties: loadLocalCpuDifficulties(),
    }),
  );
  const [practiceState, setPracticeState] = useState<TableState>(() =>
    createSoloTable(initialUser?.name || "Player", 1000, {
      cpuDifficulties: loadLocalCpuDifficulties(),
      isPracticeMode: true,
    }),
  );
  const [dailyState, setDailyState] = useState<TableState>(() => {
    const today = getLocalDateKey();
    const base = createSoloTable(initialUser?.name || "Player", 1000, {
      isDailyChallenge: true,
      dailySeed: `hrp-daily-${today}`,
    });
    return selectDealerVariant(base, base.variantId);
  });

  const lastRecordedHandRef = useRef<string>("");
  const hubBridgeRef = useRef<ReturnType<typeof createHubBridge> | null>(null);

  // Hydrate server profile & Hub Bridge
  useEffect(() => {
    const gid = guestId;
    const localName = displayName;
    const bridge = createHubBridge();
    hubBridgeRef.current = bridge;

    // Fetch server profile (works for both signed-in & returning guest)
    void fetch(`/api/profile?guestId=${encodeURIComponent(gid)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.signedIn && data.user) {
          setSignedInUser(data.user);
        }
        if (data.profile) {
          const serverName = data.profile.displayName || localName;
          setDisplayName(serverName);
          if (!data.signedIn) setStoredGuestName(serverName);

          setMeta((prev) => {
            const merged: MetaProgress = {
              ...prev,
              bankroll: Math.max(prev.bankroll, data.profile.bankroll ?? prev.bankroll),
              highestBankroll: Math.max(
                prev.highestBankroll,
                data.profile.highestBankroll ?? prev.highestBankroll,
              ),
              handsPlayed: Math.max(prev.handsPlayed, data.profile.handsPlayed ?? 0),
              handsWon: Math.max(prev.handsWon, data.profile.handsWon ?? 0),
              biggestPotWon: Math.max(prev.biggestPotWon, data.profile.biggestPotWon ?? 0),
              variantsPlayed: Array.from(
                new Set([...prev.variantsPlayed, ...(data.profile.variantsPlayed ?? [])]),
              ),
              variantsWon: Array.from(
                new Set([...prev.variantsWon, ...(data.profile.variantsWon ?? [])]),
              ),
            };
            saveMetaProgress(merged);
            return merged;
          });
        }
      })
      .catch(() => {});

    return () => {
      bridge.destroy();
      hubBridgeRef.current = null;
    };
  }, [guestId, displayName]);

  // Local-midnight rollover detection (on load, focus/visibilitychange, and midnight timer)
  useEffect(() => {
    const checkRollover = () => {
      const nowKey = getLocalDateKey();
      setLocalDateKey((prev) => {
        if (prev !== nowKey) {
          const fresh = createSoloTable(displayName, 1000, {
            isDailyChallenge: true,
            dailySeed: `hrp-daily-${nowKey}`,
          });
          setDailyState(selectDealerVariant(fresh, fresh.variantId));
        }
        return nowKey;
      });
    };

    const onFocus = () => checkRollover();
    const onVis = () => {
      if (document.visibilityState === "visible") checkRollover();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);

    const ms = getMsUntilLocalMidnight();
    const timer = window.setTimeout(checkRollover, ms);

    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
      window.clearTimeout(timer);
    };
  }, [displayName]);

  const activeTable =
    tab === "daily" ? dailyState : tab === "practice" ? practiceState : soloState;
  const setActiveTable =
    tab === "daily" ? setDailyState : tab === "practice" ? setPracticeState : setSoloState;

  // CPU step loop for whichever solo/practice/daily table is currently active
  useEffect(() => {
    if (tab !== "solo" && tab !== "practice" && tab !== "daily") return;
    if (activeTable.stage !== "playing") return;
    const currentSeat = activeTable.seats[activeTable.currentTurnIndex];
    if (!currentSeat || !currentSeat.isCpu) return;

    const timer = window.setTimeout(() => {
      setActiveTable((prev) => runCpuStep(prev));
    }, 360);
    return () => window.clearTimeout(timer);
  }, [tab, activeTable, setActiveTable]);

  // Record showdown results into auto-saved bankroll, MetaProgress, Postgres, and Hub Bridge (skipped for Practice Mode)
  useEffect(() => {
    if (tab !== "solo" && tab !== "practice" && tab !== "daily") return;
    if (activeTable.stage !== "showdown" || !activeTable.showdown) return;
    const handKey = `${tab}-${activeTable.handNumber}-${activeTable.variantId}`;
    if (lastRecordedHandRef.current === handKey) return;
    lastRecordedHandRef.current = handKey;

    const human = activeTable.seats[0];
    const outcome = activeTable.showdown.humanOutcome;
    const ghostWon = activeTable.showdown.ghostWon;
    const humanSummary = activeTable.showdown.seatSummaries.find((s) => s.seatId === human.id);
    const wonAmount = humanSummary?.wonAmount ?? 0;
    const variantId = activeTable.variantId;
    const handNumber = activeTable.handNumber;

    const timer = window.setTimeout(() => {
      if (outcome === "won" || outcome === "split") {
        playWinFanfare(wonAmount >= 200);
        if (wonAmount >= 150) setShakeTrigger((t) => t + 1);
        setComboStep((c) => c + 1);
      } else if (ghostWon) {
        playAlertPing();
        setShakeTrigger((t) => t + 1);
      } else {
        setComboStep(0);
      }

      if (tab === "practice") return;

      setMeta((prev) => {
        const today = getLocalDateKey();
        const newBankroll = tab === "solo" ? human.chips : prev.bankroll;
        const newHighest = Math.max(prev.highestBankroll, human.chips);
        const variantsPlayed = prev.variantsPlayed.includes(variantId)
          ? prev.variantsPlayed
          : [...prev.variantsPlayed, variantId];
        const variantsWon =
          wonAmount > 0 && !prev.variantsWon.includes(variantId)
            ? [...prev.variantsWon, variantId]
            : prev.variantsWon;

        const dailyBestScoreByDate = { ...prev.dailyBestScoreByDate };
        const dailyCompletedDates = [...prev.dailyCompletedDates];
        if (tab === "daily") {
          dailyBestScoreByDate[today] = Math.max(dailyBestScoreByDate[today] ?? 0, human.chips);
          if (!dailyCompletedDates.includes(today)) dailyCompletedDates.push(today);
        }

        const updated: MetaProgress = {
          ...prev,
          bankroll: newBankroll,
          highestBankroll: newHighest,
          handsPlayed: prev.handsPlayed + 1,
          handsWon: prev.handsWon + (wonAmount > 0 ? 1 : 0),
          biggestPotWon: Math.max(prev.biggestPotWon, wonAmount),
          variantsPlayed,
          variantsWon,
          dailyBestScoreByDate,
          dailyCompletedDates,
        };
        saveMetaProgress(updated);

        // Async sync to Postgres profile & leaderboard (non-blocking)
        void fetch("/api/profile", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            displayName,
            guestId,
            ...updated,
          }),
        }).catch(() => {});

        void fetch("/api/leaderboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: tab === "daily" ? "daily" : "all_time",
            dateKey: today,
            score:
              tab === "daily"
                ? dailyBestScoreByDate[today] ?? human.chips
                : updated.highestBankroll,
            handsWon: updated.handsWon,
            bestPot: updated.biggestPotWon,
            variantsMastered: updated.variantsWon.length,
            displayName,
            guestId,
          }),
        }).catch(() => {});

        if (tab === "daily") {
          hubBridgeRef.current?.reportProgress({
            date: today,
            status: wonAmount > 0 ? "solved" : "in-progress",
            summaryNote: `Bankroll $${human.chips.toLocaleString()}`,
            metrics: {
              score: human.chips,
              moves: handNumber,
            },
            updatedAt: new Date().toISOString(),
          });
        }

        return updated;
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [tab, activeTable, displayName, guestId]);

  const handleToggleMute = () => {
    const next = !muted;
    setMutedState(next);
    setMuted(next);
  };

  const handleSaveDisplayName = useCallback(
    async (newName: string) => {
      setDisplayName(newName);
      setStoredGuestName(newName);
      setSoloState((prev) => ({
        ...prev,
        seats: prev.seats.map((s) => (s.isHuman ? { ...s, name: newName } : s)),
      }));
      setPracticeState((prev) => ({
        ...prev,
        seats: prev.seats.map((s) => (s.isHuman ? { ...s, name: newName } : s)),
      }));
      setDailyState((prev) => ({
        ...prev,
        seats: prev.seats.map((s) => (s.isHuman ? { ...s, name: newName } : s)),
      }));

      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: newName,
          guestId,
          ...meta,
        }),
      });
      if (!res.ok) throw new Error("Failed to persist name");
    },
    [guestId, meta],
  );

  // Wrapped table action handlers with audio/haptics feedback
  const handleSelectVariant = (variantId: string) => {
    playCardFlip(1);
    setActiveTable((prev) => selectDealerVariant(prev, variantId));
  };

  const handleCollectAntes = () => {
    playChipClick(1);
    setActiveTable((prev) => collectAntesAndDeal(prev));
  };

  const handleBet = (action: BetAction) => {
    if (action.type === "fold") {
      playFoldSwoosh();
    } else if (action.type === "all-in") {
      playChipClick(comboStep + 4);
      setShakeTrigger((t) => t + 1);
    } else {
      playChipClick(comboStep);
    }
    setActiveTable((prev) => applyBetAction(prev, 0, action));
  };

  const handleDraw = (discardIds: string[]) => {
    playCardFlip(discardIds.length);
    setActiveTable((prev) => applyDrawAction(prev, 0, discardIds));
  };

  const handlePassCards = (cardIds: string[]) => {
    playCardFlip(cardIds.length);
    setActiveTable((prev) => applyPassCardsAction(prev, 0, cardIds));
  };

  const handleChooseFlip = (cardId: string) => {
    playCardFlip(2);
    setActiveTable((prev) => applyChooseFlipAction(prev, 0, cardId));
  };

  const handleFlipToBeat = (cardId?: string) => {
    playCardFlip(3);
    setActiveTable((prev) => applyFlipToBeatAction(prev, 0, cardId));
  };

  const handlePaidExtra = (accept: boolean) => {
    if (accept) playChipClick(3);
    else playFoldSwoosh();
    setActiveTable((prev) => applyPaidExtraAction(prev, 0, accept));
  };

  const handleCardOffer = (decision: "take" | "decline") => {
    playCardFlip(decision === "take" ? 3 : 1);
    setActiveTable((prev) => applyCardOfferAction(prev, 0, decision));
  };

  const handleCardOfferBet = (
    action: { type: "pass" } | { type: "bet"; amount: number } | { type: "all-in" },
  ) => {
    if (action.type === "pass") {
      playChipClick(0);
    } else if (action.type === "all-in") {
      playChipClick(5);
      setShakeTrigger((n) => n + 1);
    } else {
      playChipClick(3);
    }
    setActiveTable((prev) => applyCardOfferRecipientBet(prev, 0, action));
  };

  const handleSwitchPracticeVariant = () => {
    playCardFlip(1);
    setPracticeState((prev) => ({
      ...createSoloTable(displayName, 1000, {
        cpuDifficulties,
        isPracticeMode: true,
      }),
      handNumber: prev.handNumber + 1,
    }));
  };

  const handlePurchaseCard = (slotId: string) => {
    playChipClick(3);
    playCardFlip(2);
    setActiveTable((prev) => applyPurchaseCardAction(prev, 0, slotId));
  };

  const handleHereYouGoDecision = (
    decision: { type: "keep" } | { type: "give"; targetSeatIndex: number },
  ) => {
    playCardFlip(decision.type === "keep" ? 3 : 1);
    setActiveTable((prev) => applyHereYouGoDecision(prev, 0, decision));
  };

  const handleHereYouGoBet = (
    action: { type: "pass" } | { type: "bet"; amount: number } | { type: "all-in" },
  ) => {
    if (action.type === "pass") {
      playChipClick(0);
    } else if (action.type === "all-in") {
      playChipClick(5);
      setShakeTrigger((n) => n + 1);
    } else {
      playChipClick(3);
    }
    setActiveTable((prev) => applyHereYouGoRecipientBet(prev, 0, action));
  };

  const handleCrossLine = (line: "vertical" | "horizontal") => {
    playAlertPing();
    setActiveTable((prev) => applyCrossLineChoice(prev, 0, line));
  };

  const handleDealerCrossFlip = (position: CrossPosition) => {
    playCardFlip(1);
    setActiveTable((prev) => applyDealerCrossFlip(prev, 0, position));
  };

  const handleNextHand = () => {
    playCardFlip(0);
    setActiveTable((prev) => startNextHand(prev));
  };

  const handleApplyLocalCpus = (nextDiffs: CpuDifficulty[]) => {
    const clamped = nextDiffs.slice(0, MAX_CPU_PLAYERS);
    if (clamped.length === 0) return;
    setCpuDifficulties(clamped);
    saveLocalCpuDifficulties(clamped);
    setSoloState(createSoloTable(displayName, meta.bankroll, { cpuDifficulties: clamped }));
    setPracticeState(
      createSoloTable(displayName, 1000, { cpuDifficulties: clamped, isPracticeMode: true }),
    );
    playChipClick(2);
    setShowCpuSetup(false);
  };

  const handleCpuCountChange = (count: number) => {
    const clamped = Math.max(1, Math.min(MAX_CPU_PLAYERS, count));
    const defaults: CpuDifficulty[] = ["rookie", "casual", "tight", "aggressive", "shark"];
    const next: CpuDifficulty[] = [];
    for (let i = 0; i < clamped; i++) {
      next.push(cpuDifficulties[i] ?? defaults[i] ?? "casual");
    }
    setCpuDifficulties(next);
  };

  const handleCpuDifficultyChange = (seatIdx: number, diff: CpuDifficulty) => {
    setCpuDifficulties((prev) => prev.map((d, i) => (i === seatIdx ? diff : d)));
  };

  const handleTimeout = useCallback(() => {
    playAlertPing();
    setActiveTable((prev) => handleTurnTimeout(prev));
  }, [setActiveTable]);

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: "solo", label: "Solo Table", icon: <Spade className="h-4 w-4" aria-hidden="true" /> },
    {
      id: "practice",
      label: "Practice",
      icon: <FlaskConical className="h-4 w-4" aria-hidden="true" />,
    },
    { id: "daily", label: "Daily Seed", icon: <Calendar className="h-4 w-4" aria-hidden="true" /> },
    { id: "rooms", label: "Private Room", icon: <Users className="h-4 w-4" aria-hidden="true" /> },
    { id: "rules", label: "Rules", icon: <BookOpen className="h-4 w-4" aria-hidden="true" /> },
    { id: "leaderboard", label: "Leaderboard", icon: <Trophy className="h-4 w-4" aria-hidden="true" /> },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#06241B] text-slate-100">
      {/* Header Bar */}
      <header className="sticky top-0 z-30 border-b border-emerald-800/70 bg-[#041A13]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400 text-slate-950 shadow-md">
              <Spade className="h-5 w-5 fill-current" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-sm font-black tracking-tight text-white sm:text-base">
                House Rules Poker
              </h1>
              <p className="text-[10px] font-semibold text-emerald-300/80">
                15 Variants · No-Limit · {meta.variantsWon.length}/15 Mastered
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Auto-saved Bankroll Pill */}
            <div
              aria-label={`Auto-saved bankroll: ${meta.bankroll} dollars`}
              className="flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-slate-950 px-3 py-1.5 text-xs font-black text-amber-300"
            >
              <Coins className="h-3.5 w-3.5" aria-hidden="true" />
              <span>${meta.bankroll.toLocaleString()}</span>
            </div>

            {/* Mute toggle */}
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? "Unmute sound and haptics" : "Mute sound and haptics"}
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-rose-400" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              )}
            </button>

            {/* Auth controls */}
            {signedInUser ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTab("leaderboard")}
                  className="hidden rounded-xl border border-emerald-700 bg-emerald-950 px-2.5 py-1.5 text-xs font-bold text-emerald-200 hover:border-amber-400 sm:inline-block"
                >
                  {displayName}
                </button>
                <SignOutButton className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:border-rose-400" />
              </div>
            ) : (
              <Link
                href="/auth"
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-600/60 bg-emerald-950 px-3 py-1.5 text-xs font-bold text-emerald-100 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav
          aria-label="Primary sections"
          className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-3 pb-2 sm:px-4"
        >
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                  active
                    ? "bg-amber-400 text-slate-950 shadow-sm"
                    : "bg-slate-900/70 text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-3 py-4 sm:px-4">
        {(tab === "solo" || tab === "practice" || tab === "daily") && (
          <>
            {(tab === "solo" || tab === "practice") && (
              <section
                aria-label="Local CPU table settings"
                className="flex flex-col gap-2 rounded-2xl border border-emerald-700/50 bg-slate-950/80 px-4 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-emerald-100">
                    <span className="font-extrabold text-amber-300">
                      {tab === "practice" ? "Practice Mode (Local Only)" : "Local Table"}:{" "}
                      {activeTable.seats.length - 1} CPU
                      {activeTable.seats.length - 1 === 1 ? "" : "s"}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-300">
                      {tab === "practice"
                        ? "Pick any game every hand · Does not affect bankroll or leaderboard"
                        : `$${DEFAULT_ANTE} Ante · $5 Increments`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCpuSetup((open) => !open)}
                    aria-expanded={showCpuSetup}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-600/60 bg-emerald-950 px-3 py-1.5 font-bold text-emerald-200 transition-colors hover:border-amber-400 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    {showCpuSetup ? "Hide CPU Setup" : "Configure CPUs"}
                  </button>
                </div>

                {showCpuSetup && (
                  <div className="mt-1 flex flex-col gap-3 border-t border-slate-800 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-200">
                        Number of CPU Opponents (1–{MAX_CPU_PLAYERS}):
                      </span>
                      <div className="flex items-center gap-1.5" role="group" aria-label="CPU count">
                        {[1, 2, 3, 4, 5].map((count) => (
                          <button
                            key={count}
                            type="button"
                            onClick={() => handleCpuCountChange(count)}
                            aria-pressed={cpuDifficulties.length === count}
                            className={`min-h-[40px] min-w-[40px] rounded-xl font-black transition-transform active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                              cpuDifficulties.length === count
                                ? "bg-amber-400 text-slate-950"
                                : "border border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400"
                            }`}
                          >
                            {count}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                      {cpuDifficulties.map((diff, idx) => (
                        <label
                          key={idx}
                          className="flex flex-col gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-2.5"
                        >
                          <span className="text-[11px] font-bold text-emerald-300">
                            CPU Seat {idx + 1}
                          </span>
                          <select
                            value={diff}
                            onChange={(e) =>
                              handleCpuDifficultyChange(idx, e.target.value as CpuDifficulty)
                            }
                            aria-label={`CPU Seat ${idx + 1} difficulty`}
                            className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-bold text-white focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/50"
                          >
                            {CPU_PERSONAS.map((p) => (
                              <option key={p.difficulty} value={p.difficulty}>
                                {p.name} ({p.difficulty[0].toUpperCase() + p.difficulty.slice(1)})
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleApplyLocalCpus(cpuDifficulties)}
                        className="min-h-[44px] rounded-xl bg-amber-400 px-5 py-2 text-xs font-black text-slate-950 transition-transform hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        Apply &amp; Deal New Table
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {tab === "daily" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-purple-500/40 bg-purple-950/30 px-4 py-2.5 text-xs">
                <p className="font-bold text-purple-100">
                  Daily Seeded Table ({localDateKey}) — Resets at 12:00 AM local time. Everyone
                  plays the same variant sequence and deck order!
                </p>
                <span className="font-mono font-extrabold text-amber-300">
                  Today&apos;s Best: $
                  {(meta.dailyBestScoreByDate[localDateKey] ?? 1000).toLocaleString()}
                </span>
              </div>
            )}

            <PokerTable
              state={activeTable}
              humanSeatIndex={0}
              meta={meta}
              shakeTrigger={shakeTrigger}
              onSelectVariant={handleSelectVariant}
              onCollectAntes={handleCollectAntes}
              onBet={handleBet}
              onDraw={handleDraw}
              onPassCards={handlePassCards}
              onChooseFlip={handleChooseFlip}
              onFlipToBeat={handleFlipToBeat}
              onPaidExtra={handlePaidExtra}
              onCardOffer={handleCardOffer}
              onCardOfferBet={handleCardOfferBet}
              onPurchaseCard={handlePurchaseCard}
              onHereYouGoDecision={handleHereYouGoDecision}
              onHereYouGoBet={handleHereYouGoBet}
              onCrossLineChoice={handleCrossLine}
              onDealerCrossFlip={handleDealerCrossFlip}
              onNextHand={handleNextHand}
              onOpenRules={(vid) => setRulesModalVariantId(vid)}
              onSwitchPracticeVariant={
                tab === "practice" ? handleSwitchPracticeVariant : undefined
              }
              onTurnTimeout={handleTimeout}
            />
          </>
        )}

        {tab === "rooms" && (
          <PrivateRoomPanel
            displayName={displayName}
            guestId={guestId}
            meta={meta}
            onDisplayNameChange={(name) => {
              setDisplayName(name);
              if (!signedInUser) setStoredGuestName(name);
            }}
            onOpenRules={(vid) => setRulesModalVariantId(vid)}
          />
        )}

        {tab === "rules" && (
          <RulesViewer
            selectedVariantId={rulesPageVariantId}
            onSelectVariant={setRulesPageVariantId}
            embedded
          />
        )}

        {tab === "leaderboard" && (
          <LeaderboardPanel
            displayName={displayName}
            signedIn={Boolean(signedInUser)}
            guestId={guestId}
            meta={meta}
            onSaveDisplayName={handleSaveDisplayName}
          />
        )}
      </main>

      {/* In-game Rules Modal */}
      {rulesModalVariantId && (
        <RulesViewer
          selectedVariantId={rulesModalVariantId}
          onSelectVariant={setRulesModalVariantId}
          onClose={() => setRulesModalVariantId(null)}
        />
      )}
    </div>
  );
}
