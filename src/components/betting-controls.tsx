"use client";

import { useEffect, useState } from "react";
import {
  canSeatOpenBetting,
  CHIP_INCREMENT,
  formatCrossPositionName,
  getCurrentPhase,
  roundToChipIncrement,
  type BetAction,
} from "@/lib/poker/engine";
import { formatCardShort } from "@/lib/poker/evaluator";
import type { CrossPosition, TableState } from "@/lib/poker/types";
import { getVariantById } from "@/lib/poker/variants";

interface BettingControlsProps {
  state: TableState;
  humanSeatIndex: number;
  selectedDrawIds: string[];
  onBet: (action: BetAction) => void;
  onDraw: () => void;
  onPassCards?: () => void;
  onFlipToBeat: () => void;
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
  onDealerCrossFlip?: (position: CrossPosition) => void;
}

export function BettingControls({
  state,
  humanSeatIndex,
  selectedDrawIds,
  onBet,
  onDraw,
  onPassCards,
  onFlipToBeat,
  onPaidExtra,
  onCardOffer,
  onCardOfferBet,
  onPurchaseCard,
  onHereYouGoDecision,
  onHereYouGoBet,
  onDealerCrossFlip,
}: BettingControlsProps) {
  const human = state.seats[humanSeatIndex];
  const variant = getVariantById(state.variantId);
  const phase = getCurrentPhase(state);
  const isHumanTurn =
    state.stage === "playing" &&
    state.currentTurnIndex === humanSeatIndex &&
    Boolean(human) &&
    !human.folded &&
    !human.sittingOut;

  const toCall = human ? Math.max(0, state.currentBet - human.currentBet) : 0;
  const maxTotalBet = human ? human.currentBet + human.chips : 0;
  const minRaiseTarget = Math.min(
    maxTotalBet,
    roundToChipIncrement(Math.max(state.currentBet + state.minRaise, state.ante * 2)),
  );

  const turnKey = `${state.handNumber}-${state.phaseIndex}-${state.currentTurnIndex}-${minRaiseTarget}`;
  const [raiseState, setRaiseState] = useState<{ key: string; value: number }>({
    key: turnKey,
    value: minRaiseTarget,
  });
  const [ghostFoldState, setGhostFoldState] = useState<{ key: string; open: boolean }>({
    key: turnKey,
    open: false,
  });

  const raiseAmount = raiseState.key === turnKey ? raiseState.value : minRaiseTarget;
  const setRaiseAmount = (val: number) => setRaiseState({ key: turnKey, value: val });
  const confirmGhostFold = ghostFoldState.key === turnKey ? ghostFoldState.open : false;
  const setConfirmGhostFold = (open: boolean) => setGhostFoldState({ key: turnKey, open });

  const openCheck = human
    ? canSeatOpenBetting(state, humanSeatIndex)
    : { allowed: true };

  const isBettingActive =
    phase?.type === "bet" ||
    (phase?.type === "flip-to-beat" && state.flipToBeat?.step === "betting") ||
    (phase?.type === "offer-up-card" && state.cardOffer?.step === "mini-betting") ||
    (phase?.type === "here-you-go" && state.hereYouGo?.step === "mini-betting");

  // Keyboard shortcuts for accessibility & power users (F Fold, C Check/Call, R Raise, A All-In)
  useEffect(() => {
    if (!isHumanTurn || !isBettingActive || state.paidExtraPrompt) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      const key = e.key.toLowerCase();
      if (key === "f") {
        e.preventDefault();
        if (variant.ghostSeat?.enabled && !confirmGhostFold) {
          setGhostFoldState({ key: turnKey, open: true });
        } else {
          setGhostFoldState({ key: turnKey, open: false });
          onBet({ type: "fold" });
        }
      } else if (key === "c") {
        e.preventDefault();
        onBet(toCall === 0 ? { type: "check" } : { type: "call" });
      } else if (key === "r" && openCheck.allowed && human.chips > toCall) {
        e.preventDefault();
        onBet({ type: "raise", amount: raiseAmount });
      } else if (key === "a" && (openCheck.allowed || toCall > 0) && human.chips > 0) {
        e.preventDefault();
        onBet({ type: "all-in" });
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [
    isHumanTurn,
    isBettingActive,
    state.paidExtraPrompt,
    toCall,
    openCheck.allowed,
    human?.chips,
    raiseAmount,
    variant.ghostSeat?.enabled,
    confirmGhostFold,
    turnKey,
    onBet,
  ]);

  if (!isHumanTurn || !human || !phase) {
    const activeSeat = state.seats[state.currentTurnIndex];
    return (
      <div
        aria-live="polite"
        className="flex min-h-[56px] items-center justify-center rounded-2xl border border-emerald-700/40 bg-slate-950/75 px-4 py-3 text-sm font-medium text-emerald-100/80"
      >
        {state.stage === "playing" && activeSeat
          ? `Waiting for ${activeSeat.name} (${phase?.label ?? "Action"})…`
          : "Table ready"}
      </div>
    );
  }

  // 1. Paid Extra Action Prompt (Nighttime Baseball 4 Balls)
  if (state.paidExtraPrompt && state.paidExtraPrompt.seatIndex === humanSeatIndex) {
    const prompt = state.paidExtraPrompt;
    return (
      <div
        role="region"
        aria-label="Paid extra card action"
        className="flex flex-col gap-2.5 rounded-2xl border-2 border-amber-400 bg-slate-950/95 p-3.5 shadow-xl"
      >
        <div className="text-center">
          <p className="text-xs font-extrabold tracking-wider text-amber-300 uppercase">
            {prompt.label} · Flipped {formatCardShort(prompt.triggerCard)}
          </p>
          <p className="mt-0.5 text-xs text-slate-200">{prompt.description}</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onPaidExtra(true)}
            className="min-h-[48px] rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-slate-950 transition-transform hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Pay ${prompt.cost} for Bonus Card
          </button>
          <button
            type="button"
            onClick={() => onPaidExtra(false)}
            className="min-h-[48px] rounded-xl border border-slate-600 bg-slate-800 px-4 py-2.5 text-sm font-bold text-slate-100 transition-transform hover:bg-slate-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            No Thanks
          </button>
        </div>
      </div>
    );
  }

  // 2. Do You Want This Card? Offer Prompt & Voluntary Post-Receive Bet
  if (phase.type === "offer-up-card" && state.cardOffer && state.cardOffer.step !== "mini-betting") {
    const offer = state.cardOffer;
    if (offer.step === "recipient-bet") {
      const minBet = Math.min(human.chips, state.ante * 2);
      const chosenBet = Math.max(minBet, Math.min(human.chips, raiseAmount));
      return (
        <div
          role="region"
          aria-label="Voluntary bet after receiving card"
          className="flex flex-col gap-2.5 rounded-2xl border-2 border-emerald-400 bg-slate-950/95 p-3.5 shadow-xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-extrabold tracking-wide text-emerald-300 uppercase">
              You Received {formatCardShort(offer.card)} — Voluntary Bet or No Bet?
            </span>
            <span className="font-mono text-amber-300">Pot: ${state.pot}</span>
          </div>
          {human.chips > minBet && (
            <div className="flex items-center gap-3 rounded-xl bg-slate-900 px-3 py-2">
              <label htmlFor="offer-bet-slider" className="text-xs font-bold text-slate-300">
                Bet Size
              </label>
              <input
                id="offer-bet-slider"
                type="range"
                min={minBet}
                max={human.chips}
                step={CHIP_INCREMENT}
                value={chosenBet}
                onChange={(e) => setRaiseAmount(Number(e.target.value))}
                className="h-2 flex-1 accent-amber-400"
              />
              <span className="min-w-[60px] text-right font-mono text-xs font-black text-amber-300">
                ${chosenBet}
              </span>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onCardOfferBet({ type: "pass" })}
              className="min-h-[48px] rounded-xl border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-extrabold text-white transition-transform hover:bg-slate-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              No Bet
            </button>
            <button
              type="button"
              onClick={() => onCardOfferBet({ type: "bet", amount: chosenBet })}
              className="min-h-[48px] rounded-xl bg-amber-400 px-3 py-2 text-sm font-black text-slate-950 transition-transform hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Bet ${chosenBet}
            </button>
            <button
              type="button"
              onClick={() => onCardOfferBet({ type: "all-in" })}
              className="min-h-[48px] rounded-xl bg-orange-500 px-3 py-2 text-sm font-black text-white transition-transform hover:bg-orange-400 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              All-In (${human.chips})
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        role="region"
        aria-label="Offered card decision"
        className="flex flex-col gap-2.5 rounded-2xl border-2 border-amber-400 bg-slate-950/95 p-3.5 shadow-xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-extrabold tracking-wide text-amber-300 uppercase">
            Dealer Offers: {formatCardShort(offer.card)} (Face Up)
          </span>
          <span className="rounded-full bg-slate-800 px-2.5 py-0.5 font-semibold text-slate-200">
            Declines: {offer.declines} / {offer.maxDeclines}
            {offer.mustTake ? " · MUST TAKE" : ""}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onCardOffer("take")}
            aria-label={`Take ${formatCardShort(offer.card)} face up`}
            className="min-h-[48px] rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 transition-transform hover:bg-emerald-400 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            Take {formatCardShort(offer.card)}
          </button>
          <button
            type="button"
            disabled={offer.mustTake}
            onClick={() => onCardOffer("decline")}
            aria-label={
              offer.mustTake
                ? "Cannot decline after two declines; you must take this card"
                : `Decline ${formatCardShort(offer.card)} and pass left`
            }
            className="min-h-[48px] rounded-xl border border-slate-600 bg-slate-800 px-4 py-2.5 text-sm font-bold text-slate-100 transition-transform hover:bg-slate-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            {offer.mustTake ? "Must Take (2 Declines)" : "Decline & Pass"}
          </button>
        </div>
      </div>
    );
  }

  // 2.5 The Purchase Game / Extended Card Market Controls
  if (phase.type === "purchase-market" && state.purchaseMarket) {
    const market = state.purchaseMarket;
    return (
      <div
        role="region"
        aria-label="Purchase card market controls"
        className="flex flex-col gap-2.5 rounded-2xl border-2 border-amber-400 bg-slate-950/95 p-3.5 shadow-xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-extrabold tracking-wide text-amber-300 uppercase">
            Buy 1 Card From Market ({human.cards.length}/{market.targetCards} cards)
          </span>
          <span className="rounded-full bg-slate-800 px-2.5 py-0.5 font-semibold text-slate-200">
            Face-up stays public · $25 stays hidden
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {market.slots.map((slot) => {
            const actualCost = Math.min(human.chips, slot.price);
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => onPurchaseCard(slot.id)}
                aria-label={
                  slot.faceUp
                    ? `Buy ${formatCardShort(slot.card)} face up for $${actualCost}`
                    : `Buy face-down blind card for $${actualCost}`
                }
                className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl px-3 py-2 text-sm font-extrabold transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  slot.faceUp
                    ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                    : "border border-amber-400/70 bg-amber-400/20 text-amber-200 hover:bg-amber-400/30"
                }`}
              >
                <span>{slot.faceUp ? formatCardShort(slot.card) : "Blind Down"}</span>
                <span className="text-[11px] font-black opacity-90">
                  Buy ${actualCost}
                  {actualCost < slot.price ? " (All-In)" : ""}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // 2.6 Here You Go! Keep / Give & Recipient Bet Controls
  if (phase.type === "here-you-go" && state.hereYouGo && state.hereYouGo.step !== "mini-betting") {
    const hyg = state.hereYouGo;

    if (hyg.step === "choose" && hyg.drawnCard) {
      const eligibleTargets = state.seats.filter(
        (s) =>
          s.seatIndex !== humanSeatIndex &&
          !s.folded &&
          !s.sittingOut &&
          s.cards.length < hyg.targetCards,
      );
      return (
        <div
          role="region"
          aria-label="Here You Go keep or give decision"
          className="flex flex-col gap-2.5 rounded-2xl border-2 border-amber-400 bg-slate-950/95 p-3.5 shadow-xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-extrabold tracking-wide text-amber-300 uppercase">
              You Peeked: {formatCardShort(hyg.drawnCard)} (Private)
            </span>
            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 font-semibold text-slate-200">
              {hyg.mustGive
                ? "You have 7 cards — must pass"
                : hyg.mustKeep
                  ? "Everyone else has 7 — must keep"
                  : "Keep face up OR give face down"}
            </span>
          </div>

          {!hyg.mustGive && (
            <button
              type="button"
              onClick={() => onHereYouGoDecision({ type: "keep" })}
              aria-label={`Keep ${formatCardShort(hyg.drawnCard)} face up`}
              className="min-h-[48px] w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-black text-slate-950 transition-transform hover:bg-emerald-400 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Keep {formatCardShort(hyg.drawnCard)} (Flip Face Up)
            </button>
          )}

          {!hyg.mustKeep && eligibleTargets.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-bold tracking-wide text-slate-300 uppercase">
                Or Give Face Down To (Hidden from everyone else):
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {eligibleTargets.map((target) => (
                  <button
                    key={target.id}
                    type="button"
                    onClick={() =>
                      onHereYouGoDecision({ type: "give", targetSeatIndex: target.seatIndex })
                    }
                    aria-label={`Give card face down to ${target.name}`}
                    className="min-h-[44px] rounded-xl border border-amber-400/50 bg-slate-800 px-3 py-2 text-xs font-extrabold text-amber-200 transition-transform hover:border-amber-300 hover:bg-slate-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                  >
                    {target.name} ({target.cards.length}/{hyg.targetCards})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    if (hyg.step === "recipient-bet") {
      const minBet = Math.min(human.chips, state.ante * 2);
      const chosenBet = Math.max(minBet, Math.min(human.chips, raiseAmount));
      return (
        <div
          role="region"
          aria-label="Here You Go recipient betting choice"
          className="flex flex-col gap-2.5 rounded-2xl border-2 border-emerald-400 bg-slate-950/95 p-3.5 shadow-xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-extrabold tracking-wide text-emerald-300 uppercase">
              You Received the Card — Bet or Pass?
            </span>
            <span className="font-mono text-amber-300">Pot: ${state.pot}</span>
          </div>
          {human.chips > minBet && (
            <div className="flex items-center gap-3 rounded-xl bg-slate-900 px-3 py-2">
              <label htmlFor="hyg-bet-slider" className="text-xs font-bold text-slate-300">
                Bet Size
              </label>
              <input
                id="hyg-bet-slider"
                type="range"
                min={minBet}
                max={human.chips}
                step={Math.max(5, state.ante)}
                value={chosenBet}
                onChange={(e) => setRaiseAmount(Number(e.target.value))}
                className="h-2 flex-1 accent-amber-400"
              />
              <span className="min-w-[60px] text-right font-mono text-xs font-black text-amber-300">
                ${chosenBet}
              </span>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onHereYouGoBet({ type: "pass" })}
              className="min-h-[48px] rounded-xl border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-extrabold text-white transition-transform hover:bg-slate-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              No Bet
            </button>
            <button
              type="button"
              onClick={() => onHereYouGoBet({ type: "bet", amount: chosenBet })}
              className="min-h-[48px] rounded-xl bg-amber-400 px-3 py-2 text-sm font-black text-slate-950 transition-transform hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Bet ${chosenBet}
            </button>
            <button
              type="button"
              onClick={() => onHereYouGoBet({ type: "all-in" })}
              className="min-h-[48px] rounded-xl bg-orange-500 px-3 py-2 text-sm font-black text-white transition-transform hover:bg-orange-400 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              All-In (${human.chips})
            </button>
          </div>
        </div>
      );
    }
  }

  // 3. Roll Your Own: Choose a face-down card to flip
  if (phase.type === "choose-flip") {
    return (
      <div
        role="region"
        aria-label="Roll Your Own flip instruction"
        className="flex min-h-[56px] items-center justify-center rounded-2xl border-2 border-amber-400 bg-slate-950/90 px-4 py-3 text-center text-sm font-bold text-amber-200"
      >
        Tap any of your face-down cards above to roll it face up (public for the rest of the hand).
      </div>
    );
  }

  // 4. Nighttime Baseball & Extended: Flip to Beat
  if (phase.type === "flip-to-beat" && state.flipToBeat?.step !== "betting") {
    const target = state.flipToBeat?.targetHand;
    const leaderLabel =
      state.flipToBeat?.targetSeatIndex === -1
        ? "Ghost Seat"
        : state.flipToBeat?.targetSeatIndex !== null && state.flipToBeat?.targetSeatIndex !== undefined
          ? state.seats[state.flipToBeat.targetSeatIndex]?.name
          : null;
    return (
      <div
        role="region"
        aria-label="Flip to beat controls"
        className="flex flex-col gap-2 rounded-2xl border-2 border-amber-400 bg-slate-950/95 p-3.5 shadow-xl"
      >
        <p className="text-center text-xs font-semibold text-emerald-100">
          {target
            ? `Board to beat${leaderLabel ? ` (${leaderLabel})` : ""}: ${target.description}. Flip blind until you beat it!`
            : "You lead this hand — flip your first blind card face up to trigger betting."}
        </p>
        <button
          type="button"
          onClick={onFlipToBeat}
          className="min-h-[48px] w-full rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-slate-950 transition-transform hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          Flip Next Card Face Up
        </button>
      </div>
    );
  }

  // 5. Five Card Draw: Discard & Draw (Max 3)
  if (phase.type === "draw") {
    const maxDiscard = phase.maxDiscard ?? 3;
    return (
      <div
        role="region"
        aria-label="Draw replacement cards"
        className="flex flex-col gap-2 rounded-2xl border-2 border-amber-400 bg-slate-950/95 p-3.5 shadow-xl"
      >
        <p className="text-center text-xs font-semibold text-emerald-100">
          Tap up to {maxDiscard} cards in your hand above to discard ({selectedDrawIds.length}/
          {maxDiscard} selected).
        </p>
        <button
          type="button"
          onClick={onDraw}
          className="min-h-[48px] w-full rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-slate-950 transition-transform hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {selectedDrawIds.length === 0
            ? "Stand Pat (Keep All 5)"
            : `Discard & Draw ${selectedDrawIds.length} Card${selectedDrawIds.length > 1 ? "s" : ""}`}
        </button>
      </div>
    );
  }

  // 5a. Pass 3-2-1 / Pass 1-2-3: Pass Cards to the Right
  if (phase.type === "pass-cards" && state.passCards && onPassCards) {
    const passCount = state.passCards.passCount;
    const ready = selectedDrawIds.length === passCount;
    return (
      <div
        role="region"
        aria-label={`Pass ${passCount} cards right`}
        className="flex flex-col gap-2 rounded-2xl border-2 border-amber-400 bg-slate-950/95 p-3.5 shadow-xl"
      >
        <p className="text-center text-xs font-semibold text-emerald-100">
          Tap {passCount} card{passCount > 1 ? "s" : ""} in your hand above to pass to the player
          on your right ({selectedDrawIds.length}/{passCount} selected).
        </p>
        <button
          type="button"
          disabled={!ready}
          onClick={onPassCards}
          className={`min-h-[48px] w-full rounded-xl px-4 py-2.5 text-sm font-extrabold transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
            ready
              ? "bg-amber-400 text-slate-950 hover:bg-amber-300 active:scale-[0.98]"
              : "cursor-not-allowed bg-slate-800 text-slate-400"
          }`}
        >
          {ready
            ? `Pass ${passCount} Card${passCount > 1 ? "s" : ""} Right`
            : `Select ${passCount - selectedDrawIds.length} More Card${passCount - selectedDrawIds.length > 1 ? "s" : ""}`}
        </button>
      </div>
    );
  }

  // 5b. Cross Game Dealer Flip Choice (any remaining face-down Cross card)
  if (phase.type === "dealer-cross-flip" && onDealerCrossFlip) {
    const faceDown = state.communityCards.filter((c) => !c.faceUp && c.position);
    return (
      <div
        role="region"
        aria-label="Choose a Cross card to flip"
        className="flex flex-col gap-2 rounded-2xl border border-amber-400/60 bg-slate-950/95 p-3 shadow-2xl"
      >
        <p className="text-center text-xs font-bold text-amber-200">
          Dealer&apos;s Pick — Choose Any Face-Down Cross Card to Flip
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {faceDown.map((c) => {
            const pos = c.position!;
            return (
              <button
                key={pos}
                type="button"
                onClick={() => onDealerCrossFlip(pos)}
                className="min-h-[44px] rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-slate-950 shadow-md transition-transform hover:bg-amber-300 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Flip {formatCrossPositionName(pos)}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // 6. Cross Game Choose Line (handled inside CrossBoard)
  if (phase.type === "choose-line") {
    return (
      <div className="flex min-h-[52px] items-center justify-center rounded-2xl border border-amber-400/50 bg-slate-950/85 px-4 py-3 text-center text-xs font-bold text-amber-200">
        Select Vertical or Horizontal on the Cross board above and confirm before final betting.
      </div>
    );
  }

  // 7. No-Limit Betting Controls (thumb-zone, keyboard accessible, ARIA-labeled)
  const potHalf = Math.min(
    maxTotalBet,
    Math.max(minRaiseTarget, roundToChipIncrement(state.currentBet + state.pot / 2)),
  );
  const potFull = Math.min(
    maxTotalBet,
    Math.max(minRaiseTarget, roundToChipIncrement(state.currentBet + state.pot)),
  );
  const canRaise = (openCheck.allowed || toCall > 0) && human.chips > toCall;

  return (
    <div
      role="region"
      aria-label="No-Limit betting controls"
      className="flex flex-col gap-2.5 rounded-2xl border border-emerald-500/40 bg-slate-950/95 p-3 shadow-2xl"
    >
      {/* Pair to Open notice if applicable */}
      {!openCheck.allowed && toCall === 0 && (
        <p
          role="status"
          className="rounded-lg border border-amber-400/40 bg-amber-950/60 px-3 py-1.5 text-center text-xs font-semibold text-amber-200"
        >
          {openCheck.reason}
        </p>
      )}

      {/* Nighttime Baseball Extended Fold Confirmation */}
      {confirmGhostFold && variant.ghostSeat?.enabled && (
        <div
          role="alertdialog"
          aria-label="Confirm fold in Nighttime Baseball Extended"
          className="flex flex-col gap-2 rounded-xl border-2 border-rose-400 bg-rose-950/90 p-3 text-xs text-rose-100"
        >
          <p className="font-bold">
            Warning: If you fold and the Ghost Seat wins this hand, the pot carries over and you
            will sit out the restarted hand!
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmGhostFold(false);
                onBet({ type: "fold" });
              }}
              className="min-h-[44px] rounded-lg bg-rose-600 px-3 py-2 font-extrabold text-white hover:bg-rose-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Confirm Fold
            </button>
            <button
              type="button"
              onClick={() => setConfirmGhostFold(false)}
              className="min-h-[44px] rounded-lg border border-rose-300/40 bg-slate-900 px-3 py-2 font-bold text-white hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Stay In Hand
            </button>
          </div>
        </div>
      )}

      {/* Raise slider & quick presets */}
      {canRaise && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor="nl-bet-slider" className="font-semibold text-emerald-200">
              {toCall === 0 ? "Bet size" : "Raise to"}: <strong className="text-amber-300">${raiseAmount}</strong>
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRaiseAmount(minRaiseTarget)}
                className="min-h-[32px] rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-bold text-slate-200 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                Min
              </button>
              <button
                type="button"
                onClick={() => setRaiseAmount(potHalf)}
                className="min-h-[32px] rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-bold text-slate-200 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                ½ Pot
              </button>
              <button
                type="button"
                onClick={() => setRaiseAmount(potFull)}
                className="min-h-[32px] rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-bold text-slate-200 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                Pot
              </button>
            </div>
          </div>
          <input
            id="nl-bet-slider"
            type="range"
            min={minRaiseTarget}
            max={maxTotalBet}
            step={CHIP_INCREMENT}
            value={Math.min(maxTotalBet, Math.max(minRaiseTarget, raiseAmount))}
            onChange={(e) => setRaiseAmount(Number(e.target.value))}
            aria-label="No-Limit bet or raise amount"
            className="h-3 w-full cursor-pointer accent-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          />
        </div>
      )}

      {/* Primary Thumb-Zone Action Buttons (>= 48px tall) */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            if (variant.ghostSeat?.enabled && !confirmGhostFold) {
              setConfirmGhostFold(true);
            } else {
              setConfirmGhostFold(false);
              onBet({ type: "fold" });
            }
          }}
          aria-label="Fold hand (shortcut F)"
          className="min-h-[48px] rounded-xl border border-rose-500/50 bg-rose-950/70 px-3 py-2 text-sm font-extrabold text-rose-100 transition-transform hover:bg-rose-900/80 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          Fold <span className="ml-1 text-[10px] opacity-60">[F]</span>
        </button>

        <button
          type="button"
          onClick={() => onBet(toCall === 0 ? { type: "check" } : { type: "call" })}
          aria-label={
            toCall === 0
              ? "Check (shortcut C)"
              : `Call ${Math.min(human.chips, toCall)} dollars (shortcut C)`
          }
          className="min-h-[48px] rounded-xl bg-emerald-500 px-3 py-2 text-sm font-extrabold text-slate-950 transition-transform hover:bg-emerald-400 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {toCall === 0
            ? "Check"
            : toCall >= human.chips
              ? `Call All-In ($${human.chips})`
              : `Call $${toCall}`}{" "}
          <span className="ml-1 text-[10px] opacity-60">[C]</span>
        </button>

        <button
          type="button"
          disabled={!canRaise}
          onClick={() => onBet({ type: "raise", amount: raiseAmount })}
          aria-label={`${toCall === 0 ? "Bet" : "Raise to"} ${raiseAmount} dollars (shortcut R)`}
          className="min-h-[48px] rounded-xl bg-amber-400 px-3 py-2 text-sm font-extrabold text-slate-950 transition-transform hover:bg-amber-300 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {toCall === 0 ? `Bet $${raiseAmount}` : `Raise $${raiseAmount}`}{" "}
          <span className="ml-1 text-[10px] opacity-60">[R]</span>
        </button>

        <button
          type="button"
          disabled={(!openCheck.allowed && toCall === 0) || human.chips <= 0}
          onClick={() => onBet({ type: "all-in" })}
          aria-label={`Push All-In for ${human.chips} dollars (shortcut A)`}
          className="min-h-[48px] rounded-xl border border-amber-300/70 bg-gradient-to-r from-amber-600 to-orange-600 px-3 py-2 text-sm font-extrabold text-white transition-transform hover:from-amber-500 hover:to-orange-500 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          All-In (${human.chips}) <span className="ml-1 text-[10px] opacity-75">[A]</span>
        </button>
      </div>
    </div>
  );
}
