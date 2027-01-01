"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Ghost,
  Layers,
  Play,
  ScrollText,
  Sparkles,
  Timer,
  Trophy,
} from "lucide-react";
import { getCurrentPhase, type BetAction } from "@/lib/poker/engine";
import { evaluateBestHand, formatCardShort } from "@/lib/poker/evaluator";
import { getClosestMilestone } from "@/lib/poker/storage";
import type { CrossPosition, MetaProgress, SeatState, TableState } from "@/lib/poker/types";
import { getVariantById } from "@/lib/poker/variants";
import { BettingControls } from "./betting-controls";
import { CrossBoard } from "./cross-board";
import { PlayingCard } from "./playing-card";
import { VariantPicker } from "./variant-picker";

interface PokerTableProps {
  state: TableState;
  humanSeatIndex: number;
  meta: MetaProgress;
  isPrivateRoom?: boolean;
  roomCode?: string;
  shakeTrigger: number;
  onSelectVariant: (variantId: string) => void;
  onCollectAntes: () => void;
  onBet: (action: BetAction) => void;
  onDraw: (discardCardIds: string[]) => void;
  onPassCards?: (cardIds: string[]) => void;
  onChooseFlip: (cardId: string) => void;
  onFlipToBeat: (cardId?: string) => void;
  onPaidExtra: (accept: boolean) => void;
  onCardOffer: (decision: "take" | "decline") => void;
  onCardOfferBet: (
    action: { type: "pass" } | { type: "bet"; amount: number } | { type: "all-in" },
  ) => void;
  onPurchaseCard: (slotId: string) => void;
  onHereYouGoDecision: (
    decision: { type: "keep" } | { type: "give"; targetSeatIndex: number },
  ) => void;
  onHereYouGoBet: (
    action: { type: "pass" } | { type: "bet"; amount: number } | { type: "all-in" },
  ) => void;
  onCrossLineChoice: (line: "vertical" | "horizontal") => void;
  onDealerCrossFlip?: (position: CrossPosition) => void;
  onNextHand: () => void;
  onOpenRules: (variantId: string) => void;
  onSwitchPracticeVariant?: () => void;
  onTurnTimeout?: () => void;
}

export function PokerTable({
  state,
  humanSeatIndex,
  meta,
  isPrivateRoom = false,
  roomCode,
  shakeTrigger,
  onSelectVariant,
  onCollectAntes,
  onBet,
  onDraw,
  onPassCards,
  onChooseFlip,
  onFlipToBeat,
  onPaidExtra,
  onCardOffer,
  onCardOfferBet,
  onPurchaseCard,
  onHereYouGoDecision,
  onHereYouGoBet,
  onCrossLineChoice,
  onDealerCrossFlip,
  onNextHand,
  onOpenRules,
  onSwitchPracticeVariant,
  onTurnTimeout,
}: PokerTableProps) {
  const variant = getVariantById(state.variantId);
  const phase = getCurrentPhase(state);
  const human = state.seats[humanSeatIndex];
  const opponents = state.seats.filter((s) => s.seatIndex !== humanSeatIndex);
  const dealer = state.seats[state.dealerIndex];
  const isHumanDealer = state.dealerIndex === humanSeatIndex || Boolean(state.isPracticeMode);

  const phaseKey = `${state.handNumber}-${state.phaseIndex}`;
  const [drawState, setDrawState] = useState<{ key: string; ids: string[] }>({
    key: phaseKey,
    ids: [],
  });
  const selectedDrawIds = drawState.key === phaseKey ? drawState.ids : [];
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [logExpanded, setLogExpanded] = useState(true);
  const logContainerRef = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    if (!logExpanded || !logContainerRef.current) return;
    logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
  }, [state.actionLog.length, logExpanded]);

  const timerActive =
    state.stage === "playing" &&
    state.currentTurnIndex === humanSeatIndex &&
    Boolean(state.turnDeadlineMs) &&
    !isPrivateRoom;

  // Turn countdown timer (only runs when it's human's turn in solo mode)
  useEffect(() => {
    if (!timerActive || !state.turnDeadlineMs) return;
    const deadline = state.turnDeadlineMs;
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now >= deadline && onTurnTimeout) {
        onTurnTimeout();
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [timerActive, state.turnDeadlineMs, onTurnTimeout]);

  const secondsLeft =
    timerActive && state.turnDeadlineMs
      ? Math.max(0, Math.ceil((state.turnDeadlineMs - nowMs) / 1000))
      : null;

  const latestAssertive = useMemo(() => {
    const list = state.announcements.filter((a) => a.priority === "assertive");
    return list[list.length - 1]?.text ?? "";
  }, [state.announcements]);

  const latestPolite = useMemo(() => {
    const list = state.announcements.filter((a) => a.priority === "polite");
    return list[list.length - 1]?.text ?? "";
  }, [state.announcements]);

  const humanEvalPreview = useMemo(() => {
    if (!human || human.cards.length === 0 || human.folded) return null;
    const known = human.cards.filter((c) => !c.noPeek);
    if (known.length === 0) return null;
    if (variant.communityCards.layout === "line") {
      const board = state.communityCards.filter((c) => c.faceUp);
      return evaluateBestHand([...known, ...board], variant.wildCards.ranks);
    }
    return evaluateBestHand(known, variant.wildCards.ranks);
  }, [human, variant, state.communityCards]);

  const milestone = useMemo(() => getClosestMilestone(meta), [meta]);

  const toggleDrawCard = (cardId: string) => {
    const maxSelect =
      phase?.type === "pass-cards"
        ? (state.passCards?.passCount ?? 1)
        : (phase?.maxDiscard ?? 3);
    setDrawState((prev) => {
      const current = prev.key === phaseKey ? prev.ids : [];
      if (current.includes(cardId)) {
        return { key: phaseKey, ids: current.filter((id) => id !== cardId) };
      }
      if (current.length >= maxSelect) {
        return { key: phaseKey, ids: current };
      }
      return { key: phaseKey, ids: [...current, cardId] };
    });
  };

  const getDealOrder = (seatIndex: number) =>
    ((seatIndex - state.dealerIndex - 1 + state.seats.length) % state.seats.length) + 1;

  const renderOpponentSeat = (seat: SeatState) => {
    const isTurn = state.stage === "playing" && state.currentTurnIndex === seat.seatIndex;
    const isDealer = state.dealerIndex === seat.seatIndex;
    const dealOrder = getDealOrder(seat.seatIndex);

    const statusBadge = seat.satOutByGhost
      ? "SIT OUT (GHOST)"
      : seat.sittingOut
        ? "SITTING OUT"
        : seat.folded
          ? "FOLDED"
          : seat.allIn
            ? "ALL-IN"
            : isTurn
              ? "ACTING NOW"
              : "IN HAND";

    return (
      <div
        key={seat.id}
        aria-label={`${seat.name}, $${seat.chips} chips, ${statusBadge}`}
        className={`flex flex-col gap-1.5 rounded-xl border p-2 text-xs transition-all ${
          isTurn
            ? "border-amber-400 bg-emerald-900/90 ring-2 ring-amber-400/70"
            : seat.folded || seat.sittingOut
              ? "border-slate-800 bg-slate-950/60 opacity-65"
              : "border-emerald-700/50 bg-slate-950/80"
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center gap-1">
            <span
              aria-label={`Dealt #${dealOrder}`}
              title={`Dealt #${dealOrder}`}
              className="shrink-0 rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] font-black text-emerald-300"
            >
              #{dealOrder}
            </span>
            <span className="truncate font-extrabold text-white">{seat.name}</span>
            {isDealer && (
              <span
                aria-label="Dealer button"
                className="shrink-0 rounded bg-amber-400 px-1 py-0.5 text-[9px] font-black text-slate-950"
              >
                D
              </span>
            )}
          </div>
          <span className="shrink-0 font-mono text-[11px] font-bold text-emerald-300">
            ${seat.chips}
          </span>
        </div>

        {/* Status badge (text-based, never color-only) */}
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
          <span
            className={`rounded px-1.5 py-0.5 font-extrabold uppercase ${
              isTurn
                ? "bg-amber-400 text-slate-950"
                : seat.allIn
                  ? "bg-orange-500 text-white"
                  : seat.folded || seat.sittingOut
                    ? "bg-slate-800 text-slate-400"
                    : "bg-emerald-900/90 text-emerald-200"
            }`}
          >
            {statusBadge}
          </span>
          {seat.difficulty && (
            <span className="text-[9px] font-semibold tracking-wide text-slate-400 uppercase">
              {seat.difficulty}
            </span>
          )}
        </div>

        {/* Opponent Cards (hidden unless faceUp or showdown) */}
        {seat.cards.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            {seat.cards.map((card) => (
              <PlayingCard
                key={card.id}
                card={card}
                canSeeFaceDown={false}
                wildRanks={variant.wildCards.ranks}
                size="xs"
              />
            ))}
          </div>
        )}

        {seat.lastAction && (
          <p className="truncate text-[10px] font-medium text-amber-200/90">{seat.lastAction}</p>
        )}
      </div>
    );
  };

  return (
    <div
      key={shakeTrigger > 0 ? `shake-${shakeTrigger}` : "steady"}
      className={`flex flex-col gap-3 ${shakeTrigger > 0 ? "table-micro-shake" : ""}`}
    >
      {/* Screen-reader live regions for turn timer, all-in, side-pot, ghost reveal & sit-outs */}
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {latestAssertive}
      </div>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {latestPolite}
      </div>

      {/* Always-Visible Variant & Pot Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-600/50 bg-slate-950/90 px-3.5 py-2.5 shadow-lg">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-amber-400 px-2.5 py-1 text-xs font-black text-slate-950">
            Hand #{state.handNumber}
          </span>
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-extrabold text-white sm:text-base">{variant.name}</h2>
              {isPrivateRoom && roomCode && (
                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-200">
                  ROOM {roomCode} · HUMAN ONLY
                </span>
              )}
              {state.isDailyChallenge && (
                <span className="rounded bg-purple-500/25 px-1.5 py-0.5 text-[10px] font-bold text-purple-200">
                  DAILY SEED
                </span>
              )}
              {state.isPracticeMode && (
                <span className="rounded bg-teal-500/25 px-1.5 py-0.5 text-[10px] font-bold text-teal-200">
                  PRACTICE MODE · LOCAL
                </span>
              )}
            </div>
            <p className="text-[11px] text-emerald-200/80">
              Dealer: <strong>{dealer?.name}</strong> · Ante: ${state.ante} · No-Limit
              {phase && state.stage === "playing" ? ` · ${phase.label}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {secondsLeft !== null && (
            <span
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-extrabold ${
                secondsLeft <= 6
                  ? "border-rose-400 bg-rose-950 text-rose-200"
                  : "border-emerald-700 bg-emerald-950 text-emerald-200"
              }`}
            >
              <Timer className="h-3.5 w-3.5" aria-hidden="true" />
              {secondsLeft}s
            </span>
          )}
          {state.isPracticeMode && onSwitchPracticeVariant && state.stage !== "variant-pick" && (
            <button
              type="button"
              onClick={onSwitchPracticeVariant}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-500/60 bg-teal-950 px-3 py-1.5 text-xs font-bold text-teal-200 hover:border-amber-400 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Change Game
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenRules(variant.id)}
            aria-label={`Open rules for ${variant.name}`}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-bold text-amber-200 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Rules
          </button>
        </div>
      </div>

      {/* Stage 1: Dealer Variant Picker */}
      {state.stage === "variant-pick" && (
        <VariantPicker
          dealerName={dealer?.name ?? "Dealer"}
          isHumanDealer={isHumanDealer}
          wonVariants={meta.variantsWon}
          onPickVariant={onSelectVariant}
          onOpenRules={onOpenRules}
        />
      )}

      {/* Stage 2: Dealer's Variant Pick Banner BEFORE Ante Is Collected */}
      {state.stage === "ante-banner" && (
        <section
          aria-label="Dealer variant announcement before ante"
          className="flex flex-col items-center gap-3 rounded-2xl border-2 border-amber-400 bg-gradient-to-b from-emerald-950 to-slate-950 p-6 text-center shadow-2xl"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-xs font-extrabold tracking-wider text-amber-300 uppercase">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Dealer&apos;s Choice Announced
          </span>
          <h3 className="text-2xl font-black text-white">{variant.name}</h3>
          <p className="max-w-md text-sm text-emerald-100/90">{variant.tagline}</p>
          <div className="flex flex-wrap justify-center gap-2 text-xs font-bold">
            <span className="rounded-lg bg-slate-900 px-3 py-1.5 text-amber-200">
              Ante: ${state.ante} per seat
            </span>
            {state.carriedOverPot > 0 && (
              <span className="rounded-lg bg-purple-900/80 px-3 py-1.5 text-purple-100">
                Carried-Over Pot: ${state.carriedOverPot}
              </span>
            )}
            {variant.wildCards.ranks.length > 0 && (
              <span className="rounded-lg bg-amber-900/60 px-3 py-1.5 text-amber-200">
                Wilds: {variant.wildCards.ranks.join(" & ")}s
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={onCollectAntes}
              className="flex min-h-[48px] items-center gap-2 rounded-xl bg-amber-400 px-6 py-3 text-sm font-black text-slate-950 shadow-lg transition-transform hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              Collect Antes & Deal
            </button>
            <button
              type="button"
              onClick={() => onOpenRules(variant.id)}
              className="min-h-[48px] rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 text-xs font-bold text-slate-200 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Quick Rules
            </button>
          </div>
        </section>
      )}

      {/* Stage 3 & 4: Active Table Felt (Playing + Showdown) */}
      {(state.stage === "playing" || state.stage === "showdown") && (
        <>
          {/* Opponents Grid (responsive from 2 cols on narrow phone to 4 cols on desktop) */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {opponents.map(renderOpponentSeat)}
          </div>

          {/* Center Felt: Pot, Side Pots, Community Cards / Cross Board / Offer / Ghost Seat */}
          <section
            aria-label="Poker table felt and community area"
            className="relative flex flex-col items-center gap-3 rounded-3xl border-2 border-emerald-500/40 bg-gradient-to-b from-emerald-900/90 via-emerald-950 to-teal-950 p-4 shadow-[inset_0_2px_24px_rgba(0,0,0,0.5)]"
          >
            {/* Pot & Side Pots */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <div className="flex items-center gap-2 rounded-full border border-amber-400/60 bg-slate-950/90 px-4 py-1.5 shadow-md">
                <Layers className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <span className="text-xs font-bold tracking-wider text-slate-300 uppercase">
                  Total Pot
                </span>
                <span className="font-mono text-lg font-black text-amber-300">
                  ${state.pot.toLocaleString()}
                </span>
              </div>

              {state.sidePots.length > 1 &&
                state.sidePots.map((sp) => (
                  <span
                    key={sp.label}
                    className="rounded-full border border-sky-400/50 bg-sky-950/80 px-2.5 py-1 text-[11px] font-bold text-sky-200"
                  >
                    {sp.label}: ${sp.amount}
                  </span>
                ))}

              {state.currentBet > 0 && state.stage === "playing" && (
                <span className="rounded-full border border-emerald-500/50 bg-emerald-950/90 px-3 py-1 text-xs font-bold text-emerald-200">
                  Current Bet: ${state.currentBet}
                </span>
              )}
            </div>

            {/* Community Cards: Line Layout (Texas Hold'em & No Peeky Rafiki) */}
            {variant.communityCards.layout === "line" && state.communityCards.length > 0 && (
              <div className="flex flex-col items-center gap-1.5 py-1">
                {variant.id === "no-peeky-rafiki" && (
                  <span className="text-[11px] font-extrabold tracking-wider text-amber-300 uppercase">
                    7th Street Communal Card (
                    {state.communityCards[0]?.faceUp ? "Revealed" : "Face Down Until End"})
                  </span>
                )}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {state.communityCards.map((c) => (
                    <PlayingCard
                      key={c.id}
                      card={c}
                      wildRanks={variant.wildCards.ranks}
                      size="md"
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Community Cards: Cross Layout (The Cross Game) */}
            {variant.communityCards.layout === "cross" && state.communityCards.length > 0 && (
              <CrossBoard
                state={state}
                humanCards={human?.cards ?? []}
                isChoosingLine={
                  state.stage === "playing" &&
                  phase?.type === "choose-line" &&
                  state.currentTurnIndex === humanSeatIndex
                }
                isDealerChoosingFlip={
                  state.stage === "playing" &&
                  phase?.type === "dealer-cross-flip" &&
                  state.currentTurnIndex === humanSeatIndex
                }
                onFlipCrossCard={onDealerCrossFlip}
                onConfirmLine={onCrossLineChoice}
              />
            )}

            {/* Offered Card Center Display (Do You Want This Card?) */}
            {state.cardOffer && state.stage === "playing" && (
              <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-amber-400/50 bg-slate-950/80 px-4 py-3">
                <span className="text-[11px] font-extrabold tracking-wider text-amber-300 uppercase">
                  {state.cardOffer.step === "offer"
                    ? `Offered Up-Card · Round ${state.cardOffer.roundIndex} of 4`
                    : `Voluntary Bet After Card · Round ${state.cardOffer.roundIndex} of 4`}
                </span>
                <PlayingCard
                  card={state.cardOffer.card}
                  size="md"
                  badgeText={state.cardOffer.step === "offer" ? "OFFER" : "TAKEN"}
                />
                <p className="text-xs font-semibold text-slate-200">
                  {state.cardOffer.step === "offer" ? (
                    <>
                      Offered to{" "}
                      <strong>{state.seats[state.cardOffer.offeredToSeatIndex]?.name}</strong> ·
                      Declines: {state.cardOffer.declines}/{state.cardOffer.maxDeclines}
                      {state.cardOffer.mustTake ? " (Must Take)" : ""}
                    </>
                  ) : state.cardOffer.step === "recipient-bet" ? (
                    <>
                      <strong>
                        {state.seats[state.cardOffer.recipientSeatIndex ?? 0]?.name}
                      </strong>{" "}
                      received {formatCardShort(state.cardOffer.card)} — choosing voluntary bet or
                      no bet.
                    </>
                  ) : (
                    <>Voluntary betting round in progress after card received.</>
                  )}
                </p>
              </div>
            )}

            {/* Nighttime Baseball / Extended: Dealer's Separate Opening Target Card */}
            {state.flipToBeat?.openingCard && state.stage === "playing" && (
              <div
                aria-label="Dealer opening target card"
                className="flex items-center gap-3 rounded-2xl border border-amber-400/50 bg-slate-950/85 px-4 py-2.5"
              >
                <PlayingCard
                  card={state.flipToBeat.openingCard}
                  canSeeFaceDown={true}
                  size="sm"
                  badgeText="TARGET"
                />
                <div className="flex flex-col text-left">
                  <span className="text-[10px] font-extrabold tracking-wider text-amber-300 uppercase">
                    Dealer Opening Card
                  </span>
                  <span className="text-xs font-bold text-white">
                    {state.flipToBeat.targetSeatIndex === -2
                      ? `Player #1 must beat ${formatCardShort(state.flipToBeat.openingCard)}`
                      : `Opened at ${formatCardShort(state.flipToBeat.openingCard)}`}
                  </span>
                </div>
              </div>
            )}

            {/* Sliding Card Market (The Purchase Game & The Purchase Game Extended) */}
            {state.purchaseMarket && state.stage === "playing" && (
              <div
                aria-label="Purchase card market"
                className="flex w-full max-w-xl flex-col items-center gap-2 rounded-2xl border border-amber-400/50 bg-slate-950/85 px-4 py-3"
              >
                <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
                  <span className="font-extrabold tracking-wider text-amber-300 uppercase">
                    Sliding Card Market · Buy to {state.purchaseMarket.targetCards} Cards
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-semibold text-slate-200">
                    Higher face-up slots slide down when bought
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 py-1">
                  {state.purchaseMarket.slots.map((slot) => {
                    const canClick =
                      state.currentTurnIndex === humanSeatIndex &&
                      phase?.type === "purchase-market";
                    return (
                      <div key={slot.id} className="flex flex-col items-center gap-1">
                        <PlayingCard
                          card={slot.card}
                          canSeeFaceDown={false}
                          size="md"
                          badgeText={slot.faceUp ? `$${slot.price}` : `$${slot.price} BLIND`}
                          selectable={canClick}
                          onClick={canClick ? () => onPurchaseCard(slot.id) : undefined}
                        />
                        <span className="text-[11px] font-black text-amber-300">
                          ${slot.price} {slot.faceUp ? "Face Up" : "Face Down"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Here You Go! Center Stage */}
            {state.hereYouGo && state.stage === "playing" && (
              <div
                aria-label="Here You Go active card"
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-amber-400/50 bg-slate-950/85 px-4 py-3"
              >
                <span className="text-[11px] font-extrabold tracking-wider text-amber-300 uppercase">
                  Here You Go! ·{" "}
                  {state.hereYouGo.step === "choose"
                    ? `${state.seats[state.hereYouGo.pickerSeatIndex]?.name} Peeked`
                    : state.hereYouGo.step === "recipient-bet"
                      ? `${state.seats[state.hereYouGo.recipientSeatIndex ?? 0]?.name} Decides to Bet`
                      : "Recipient Bet Active"}
                </span>
                {state.hereYouGo.step === "choose" && state.hereYouGo.drawnCard && (
                  <PlayingCard
                    card={state.hereYouGo.drawnCard}
                    canSeeFaceDown={state.hereYouGo.pickerSeatIndex === humanSeatIndex}
                    size="md"
                    badgeText={
                      state.hereYouGo.pickerSeatIndex === humanSeatIndex ? "PEEK" : "HIDDEN"
                    }
                  />
                )}
                <p className="text-center text-xs font-medium text-slate-200">
                  {state.hereYouGo.step === "choose"
                    ? state.hereYouGo.pickerSeatIndex === humanSeatIndex
                      ? "Only you can see this card. Keep it face up or give it face down."
                      : `${state.seats[state.hereYouGo.pickerSeatIndex]?.name} is deciding whether to keep or pass.`
                    : state.hereYouGo.step === "recipient-bet"
                      ? `${state.seats[state.hereYouGo.recipientSeatIndex ?? 0]?.name} received the card and chooses whether to bet.`
                      : "Mini betting round in progress before the next pick."}
                </p>
              </div>
            )}

            {/* Ghost Seat (Nighttime Baseball Extended) — No Chip Stack, Never Action Controls */}
            {state.ghostSeat?.enabled && (
              <div
                aria-label="Ghost Seat, no chip stack, no player actions"
                className={`flex w-full max-w-lg flex-col items-center gap-2 rounded-2xl border p-3 ${
                  state.ghostSeat.wonHand
                    ? "border-purple-400 bg-purple-950/70 ring-2 ring-purple-400"
                    : "border-purple-500/40 bg-slate-950/75"
                }`}
              >
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-extrabold tracking-wider text-purple-200 uppercase">
                    <Ghost className="h-4 w-4 text-purple-300" aria-hidden="true" />
                    Ghost Seat
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                    No Chip Stack · No Actions
                  </span>
                  {state.ghostSeat.revealed && state.ghostSeat.evaluated && (
                    <span className="rounded bg-purple-400 px-2 py-0.5 text-[10px] font-black text-slate-950">
                      {state.ghostSeat.evaluated.description}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap justify-center gap-1">
                  {state.ghostSeat.cards.map((c) => (
                    <PlayingCard
                      key={c.id}
                      card={c}
                      canSeeFaceDown={false}
                      wildRanks={variant.wildCards.ranks}
                      size="xs"
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Live Table Ticker (Latest Announcement) */}
            {state.announcements.length > 0 && (
              <p className="max-w-xl text-center text-xs font-medium text-emerald-100/90">
                {state.announcements[state.announcements.length - 1].text}
              </p>
            )}
          </section>

          {/* Showdown Summary Card (with Plain-Text Explanations + Meta Milestone + 1-Tap Play Again) */}
          {state.stage === "showdown" && state.showdown && (
            <section
              aria-label="Showdown results"
              className="flex flex-col gap-3 rounded-2xl border-2 border-amber-400 bg-slate-950/95 p-4 shadow-2xl"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-amber-400" aria-hidden="true" />
                  <h3 className="text-lg font-black text-white">{state.showdown.headline}</h3>
                </div>
                <button
                  type="button"
                  onClick={onNextHand}
                  className="min-h-[48px] rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-black text-slate-950 shadow-md transition-transform hover:bg-amber-300 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  {state.showdown.ghostWon ? "Restart With Carried Pot" : "Play Again / Next Hand"}
                </button>
              </div>

              {/* Plain-text wild card & split-pot & ghost explanations */}
              <ul className="space-y-1 text-xs leading-relaxed text-emerald-100">
                {state.showdown.explanations.map((line, i) => (
                  <li key={i} className="rounded-lg bg-slate-900/90 px-3 py-1.5">
                    {line}
                  </li>
                ))}
              </ul>

              {state.showdown.failureInsight && (
                <p className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs font-semibold text-rose-200">
                  Why this hand went that way: {state.showdown.failureInsight}
                </p>
              )}

              {/* Seat-by-seat showdown breakdown */}
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {state.showdown.seatSummaries.map((s) => (
                  <div
                    key={s.seatId}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                      s.wonAmount > 0
                        ? "border-amber-400/60 bg-amber-400/10"
                        : "border-slate-800 bg-slate-900/60"
                    }`}
                  >
                    <div>
                      <p className="font-extrabold text-white">
                        {s.seatName}
                        {s.chosenLine ? ` (${s.chosenLine} line)` : ""}
                      </p>
                      <p className="text-[11px] text-slate-300">{s.evaluated.description}</p>
                      {s.evaluated.wildExplanation && (
                        <p className="text-[10px] text-amber-300">
                          Wilds: {s.evaluated.wildExplanation}
                        </p>
                      )}
                      {s.lowestHoleSpade && variant.splitPot.type === "lowest-spade-hole" && (
                        <p className="text-[10px] text-sky-300">
                          Lowest Hole Spade: {formatCardShort(s.lowestHoleSpade)}
                        </p>
                      )}
                    </div>
                    {s.wonAmount > 0 && (
                      <span className="font-mono text-sm font-black text-amber-300">
                        +${s.wonAmount}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {/* Unfinished Momentum: Closest Meta Loop Milestone */}
              {!isPrivateRoom && (
                <div className="rounded-xl border border-emerald-700/40 bg-emerald-950/40 p-3">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-200">
                    <span>Next Goal: {milestone.label}</span>
                    <span>
                      {milestone.current}/{milestone.target} ({milestone.percent}%)
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-all duration-300"
                      style={{ width: `${milestone.percent}%` }}
                    />
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Human Player Seat + Thumb-Zone Controls */}
          {human && (
            <section
              aria-label="Your seat and hand"
              className="flex flex-col gap-3 rounded-2xl border-2 border-emerald-500/60 bg-slate-950/90 p-3.5 shadow-2xl"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    aria-label={`Dealt #${getDealOrder(human.seatIndex)}`}
                    title={`Dealt #${getDealOrder(human.seatIndex)}`}
                    className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-black text-emerald-300"
                  >
                    #{getDealOrder(human.seatIndex)}
                  </span>
                  <span className="text-sm font-black text-white">{human.name} (YOU)</span>
                  {isHumanDealer && (
                    <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                      D
                    </span>
                  )}
                  {state.stage === "playing" && state.currentTurnIndex === humanSeatIndex && (
                    <span className="rounded bg-emerald-400 px-2 py-0.5 text-[10px] font-black text-slate-950">
                      YOUR TURN
                    </span>
                  )}
                  {human.allIn && (
                    <span className="rounded bg-orange-500 px-2 py-0.5 text-[10px] font-black text-white">
                      ALL-IN
                    </span>
                  )}
                  {human.folded && (
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-400">
                      FOLDED
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 text-xs">
                  {humanEvalPreview && (
                    <span className="rounded-lg bg-emerald-950 px-2.5 py-1 font-bold text-emerald-200">
                      {humanEvalPreview.description}
                    </span>
                  )}
                  <span className="font-mono text-base font-black text-amber-300">
                    ${human.chips.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Human Cards */}
              <div className="flex flex-wrap items-center justify-center gap-2 py-1">
                {human.cards.map((card) => {
                  const isDrawSelectable =
                    state.stage === "playing" &&
                    state.currentTurnIndex === humanSeatIndex &&
                    phase?.type === "draw";
                  const isPassSelectable =
                    state.stage === "playing" &&
                    state.currentTurnIndex === humanSeatIndex &&
                    phase?.type === "pass-cards";
                  const isRollSelectable =
                    state.stage === "playing" &&
                    state.currentTurnIndex === humanSeatIndex &&
                    phase?.type === "choose-flip" &&
                    !card.faceUp;
                  const isFlipSelectable =
                    state.stage === "playing" &&
                    state.currentTurnIndex === humanSeatIndex &&
                    phase?.type === "flip-to-beat" &&
                    state.flipToBeat?.step !== "betting" &&
                    !card.faceUp &&
                    !state.paidExtraPrompt;

                  const selectable =
                    isDrawSelectable || isPassSelectable || isRollSelectable || isFlipSelectable;

                  return (
                    <PlayingCard
                      key={card.id}
                      card={card}
                      canSeeFaceDown={!card.noPeek}
                      wildRanks={variant.wildCards.ranks}
                      size="md"
                      badgeText={card.faceUp ? "UP" : undefined}
                      selected={
                        (isDrawSelectable || isPassSelectable) &&
                        selectedDrawIds.includes(card.id)
                      }
                      selectable={selectable}
                      onClick={() => {
                        if (isDrawSelectable || isPassSelectable) toggleDrawCard(card.id);
                        else if (isRollSelectable) onChooseFlip(card.id);
                        else if (isFlipSelectable) onFlipToBeat(card.id);
                      }}
                    />
                  );
                })}
              </div>

              {/* Thumb-zone Action Controls */}
              {state.stage === "playing" && (
                <BettingControls
                  state={state}
                  humanSeatIndex={humanSeatIndex}
                  selectedDrawIds={selectedDrawIds}
                  onBet={onBet}
                  onDraw={() => onDraw(selectedDrawIds)}
                  onPassCards={onPassCards ? () => onPassCards(selectedDrawIds) : undefined}
                  onFlipToBeat={() => onFlipToBeat()}
                  onPaidExtra={onPaidExtra}
                  onCardOffer={onCardOffer}
                  onCardOfferBet={onCardOfferBet}
                  onPurchaseCard={onPurchaseCard}
                  onHereYouGoDecision={onHereYouGoDecision}
                  onHereYouGoBet={onHereYouGoBet}
                  onDealerCrossFlip={onDealerCrossFlip}
                />
              )}
            </section>
          )}

          {/* Current Game Action Log */}
          {state.actionLog.length > 0 && (
            <section
              aria-label="Current game action log"
              className="rounded-2xl border border-emerald-700/40 bg-slate-950/85 shadow-lg"
            >
              <button
                type="button"
                aria-expanded={logExpanded}
                onClick={() => setLogExpanded((open) => !open)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors hover:bg-slate-900/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <span className="flex items-center gap-2 text-xs font-extrabold tracking-wide text-emerald-200 uppercase">
                  <ScrollText className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  Action Log — Hand #{state.handNumber}
                  <span className="rounded-full bg-emerald-900/90 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                    {state.actionLog.length}
                  </span>
                </span>
                {logExpanded ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                )}
              </button>
              {logExpanded && (
                <ol
                  ref={logContainerRef}
                  className="max-h-40 space-y-1 overflow-y-auto border-t border-emerald-800/40 px-3.5 py-2.5 text-xs"
                >
                  {state.actionLog.map((entry, index) => {
                    const isLatest = index === state.actionLog.length - 1;
                    return (
                      <li
                        key={`${state.handNumber}-${index}`}
                        className={`flex items-baseline gap-2 rounded-lg px-2 py-1 transition-colors ${
                          isLatest
                            ? "bg-amber-400/15 font-semibold text-amber-100"
                            : "text-slate-300"
                        }`}
                      >
                        <span className="shrink-0 font-mono text-[10px] text-emerald-400/80">
                          {index + 1}.
                        </span>
                        <span className="leading-snug">{entry}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
