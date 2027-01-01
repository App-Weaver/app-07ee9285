import {
  compareHands,
  evaluateBestHand,
  evaluateCrossLines,
  findLowestHoleSpade,
  formatCardShort,
  RANKS,
  SUITS,
} from "./evaluator";
import type {
  AnnouncementItem,
  Card,
  CpuDifficulty,
  CrossPosition,
  EvaluatedHand,
  SeatState,
  ShowdownSeatSummary,
  SidePot,
  TableState,
} from "./types";
import { getVariantById, isVariantPlayable, PLAYABLE_VARIANTS } from "./variants";

export interface CpuPersona {
  name: string;
  difficulty: CpuDifficulty;
  tightness: number; // 0.2 (loose) to 0.8 (tight)
  aggression: number; // 0.2 (passive) to 0.85 (aggressive)
  bluffRate: number; // 0.05 to 0.3
}

export const CPU_PERSONAS: CpuPersona[] = [
  { name: "Sunny", difficulty: "rookie", tightness: 0.25, aggression: 0.25, bluffRate: 0.08 },
  { name: "Milo", difficulty: "casual", tightness: 0.38, aggression: 0.38, bluffRate: 0.12 },
  { name: "Clara", difficulty: "tight", tightness: 0.72, aggression: 0.42, bluffRate: 0.06 },
  { name: "Jinx", difficulty: "tricky", tightness: 0.46, aggression: 0.62, bluffRate: 0.26 },
  { name: "Blaze", difficulty: "aggressive", tightness: 0.35, aggression: 0.82, bluffRate: 0.22 },
  { name: "Elena", difficulty: "pro", tightness: 0.58, aggression: 0.68, bluffRate: 0.16 },
  { name: "Vance", difficulty: "shark", tightness: 0.64, aggression: 0.78, bluffRate: 0.2 },
];

export const STARTING_STACK = 1000;
export const DEFAULT_ANTE = 10;
export const TURN_TIMER_MS = 25000;

let announcementSeq = 1;

function makeAnnouncement(
  text: string,
  priority: "polite" | "assertive" = "polite",
): AnnouncementItem {
  return {
    id: `ann-${Date.now()}-${announcementSeq++}`,
    text,
    priority,
    timestamp: Date.now(),
  };
}

function pushAnnouncement(
  state: TableState,
  text: string,
  priority: "polite" | "assertive" = "polite",
): TableState {
  const item = makeAnnouncement(text, priority);
  return {
    ...state,
    announcements: [...state.announcements.slice(-14), item],
    actionLog: [...state.actionLog.slice(-40), text],
  };
}

/** Deterministic PRNG (Mulberry32) for Daily Challenge seeded deals */
function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createShuffledDeck(seed?: string): Card[] {
  const cards: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      cards.push({
        id: `${rank}-${suit}`,
        rank,
        suit,
        faceUp: false,
      });
    }
  }
  const rng = seed ? mulberry32(hashSeed(seed)) : Math.random;
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export function createSoloTable(
  playerName: string,
  bankroll: number,
  options?: { isDailyChallenge?: boolean; dailySeed?: string },
): TableState {
  const humanChips = Math.max(200, Math.min(bankroll, 2500));
  const seats: SeatState[] = [
    {
      id: "human",
      seatIndex: 0,
      name: playerName || "You",
      isHuman: true,
      isCpu: false,
      chips: humanChips,
      cards: [],
      folded: false,
      allIn: false,
      sittingOut: false,
      satOutByGhost: false,
      currentBet: 0,
      totalContribution: 0,
      hasActedThisRound: false,
    },
    ...CPU_PERSONAS.map((cpu, idx) => ({
      id: `cpu-${idx + 1}`,
      seatIndex: idx + 1,
      name: cpu.name,
      isHuman: false,
      isCpu: true,
      difficulty: cpu.difficulty,
      chips: STARTING_STACK,
      cards: [],
      folded: false,
      allIn: false,
      sittingOut: false,
      satOutByGhost: false,
      currentBet: 0,
      totalContribution: 0,
      hasActedThisRound: false,
    })),
  ];

  const defaultVariant = options?.isDailyChallenge
    ? getDailyVariantForHand(options.dailySeed ?? "daily", 1)
    : PLAYABLE_VARIANTS[0].id;

  return {
    handNumber: 1,
    stage: "variant-pick",
    variantId: defaultVariant,
    dealerIndex: 0,
    ante: DEFAULT_ANTE,
    carriedOverPot: 0,
    pot: 0,
    sidePots: [],
    deck: [],
    communityCards: [],
    seats,
    ghostSeat: null,
    phaseIndex: 0,
    currentTurnIndex: 0,
    currentBet: 0,
    minRaise: DEFAULT_ANTE * 2,
    openedThisRound: false,
    cardOffer: null,
    paidExtraPrompt: null,
    flipToBeat: null,
    pendingDrawSelection: [],
    turnDeadlineMs: null,
    showdown: null,
    announcements: [
      makeAnnouncement(
        "Welcome to House Rules Poker. Dealer chooses the variant for Hand #1.",
        "polite",
      ),
    ],
    actionLog: ["Table opened with 8 seats (You + 7 difficulty-tuned CPUs)."],
    isDailyChallenge: options?.isDailyChallenge,
    dailySeed: options?.dailySeed,
  };
}

export function getDailyVariantForHand(dailySeed: string, handNumber: number): string {
  const rng = mulberry32(hashSeed(`${dailySeed}-variant-${handNumber}`));
  const idx = Math.floor(rng() * PLAYABLE_VARIANTS.length);
  return PLAYABLE_VARIANTS[idx].id;
}

export function getActiveSeats(seats: SeatState[]): SeatState[] {
  return seats.filter((s) => !s.folded && !s.sittingOut);
}

export function getBettingEligibleSeats(seats: SeatState[]): SeatState[] {
  return seats.filter((s) => !s.folded && !s.sittingOut && !s.allIn && s.chips > 0);
}

export function findNextSeatIndex(
  seats: SeatState[],
  fromIndex: number,
  predicate: (seat: SeatState) => boolean,
): number {
  const n = seats.length;
  for (let step = 1; step <= n; step++) {
    const idx = (fromIndex + step) % n;
    if (predicate(seats[idx])) return idx;
  }
  return -1;
}

export function getCurrentPhase(state: TableState) {
  const variant = getVariantById(state.variantId);
  return variant.phases[state.phaseIndex] ?? null;
}

export function getNextCrossFlipPosition(state: TableState): CrossPosition | null {
  const variant = getVariantById(state.variantId);
  if (variant.communityCards.layout !== "cross") return null;
  for (let i = state.phaseIndex; i < variant.phases.length; i++) {
    const step = variant.phases[i];
    if (step.type === "community-flip" && step.positions?.length) {
      const pos = step.positions[0];
      const card = state.communityCards.find((c) => c.position === pos);
      if (card && !card.faceUp) return pos;
    }
  }
  return null;
}

export function formatCrossPositionName(pos: CrossPosition): string {
  switch (pos) {
    case "center":
      return "Center card";
    case "north":
      return "North end";
    case "east":
      return "East end";
    case "south":
      return "South end";
    case "west":
      return "West end";
  }
}

/**
 * Dealer selects a variant. Unconfigured house slots are strictly rejected.
 */
export function selectDealerVariant(state: TableState, variantId: string): TableState {
  if (!isVariantPlayable(variantId)) {
    return pushAnnouncement(
      state,
      "That house variant does not have completed rules yet and cannot be picked.",
      "assertive",
    );
  }
  const variant = getVariantById(variantId);
  const dealer = state.seats[state.dealerIndex];
  const next: TableState = {
    ...state,
    variantId: variant.id,
    stage: "ante-banner",
    showdown: null,
  };
  return pushAnnouncement(
    next,
    `${dealer.name} chose ${variant.name}. Antes ($${state.ante}) will be collected next.`,
    "assertive",
  );
}

/**
 * Collects antes (preserving any carried-over pot and ghost sit-outs) and deals initial cards.
 */
export function collectAntesAndDeal(state: TableState): TableState {
  if (!isVariantPlayable(state.variantId)) {
    return state;
  }
  const variant = getVariantById(state.variantId);
  const seed = state.dailySeed ? `${state.dailySeed}-hand-${state.handNumber}` : undefined;
  const deck = createShuffledDeck(seed);

  let pot = state.carriedOverPot;
  const seats: SeatState[] = state.seats.map((seat) => {
    // Re-buy broke CPUs between normal hands (not during a ghost carryover) so table stays lively
    let chips = seat.chips;
    if (seat.isCpu && chips < state.ante && state.carriedOverPot === 0) {
      chips = STARTING_STACK;
    }

    const sittingOut = seat.satOutByGhost || chips <= 0;
    if (sittingOut) {
      return {
        ...seat,
        chips,
        cards: [],
        folded: true,
        allIn: false,
        sittingOut: true,
        currentBet: 0,
        totalContribution: 0,
        hasActedThisRound: false,
        lastAction: seat.satOutByGhost ? "Sitting out (Ghost win)" : "Out",
        chosenLine: undefined,
      };
    }

    const antePaid = Math.min(chips, state.ante);
    const remaining = chips - antePaid;
    pot += antePaid;
    return {
      ...seat,
      chips: remaining,
      cards: [],
      folded: false,
      allIn: remaining === 0,
      sittingOut: false,
      currentBet: 0,
      totalContribution: antePaid,
      hasActedThisRound: false,
      lastAction: `Ante $${antePaid}`,
      chosenLine: undefined,
    };
  });

  // Deal initial private cards
  const dealFromDeck = (faceUp: boolean, noPeek?: boolean): Card => {
    const c = deck.pop()!;
    return { ...c, faceUp, noPeek };
  };

  for (const seat of seats) {
    if (seat.sittingOut) continue;
    const dealt: Card[] = [];
    for (let i = 0; i < variant.privateCards.initialDown; i++) {
      dealt.push(dealFromDeck(false, variant.privateCards.noPeek));
    }
    for (let i = 0; i < variant.privateCards.initialUp; i++) {
      dealt.push(dealFromDeck(true, false));
    }
    seat.cards = dealt;
  }

  // Deal community cards face down
  const communityCards: Card[] = [];
  if (variant.communityCards.layout === "cross" && variant.communityCards.positions) {
    for (const pos of variant.communityCards.positions) {
      const c = dealFromDeck(false);
      c.position = pos;
      communityCards.push(c);
    }
  } else if (variant.communityCards.layout === "line") {
    for (let i = 0; i < variant.communityCards.count; i++) {
      communityCards.push(dealFromDeck(false));
    }
  }

  // Ghost seat for Nighttime Baseball Extended
  const ghostSeat = variant.ghostSeat?.enabled
    ? {
        enabled: true,
        name: "Ghost Seat",
        cards: Array.from({ length: 7 }, () => dealFromDeck(false)),
        revealed: false,
      }
    : null;

  let next: TableState = {
    ...state,
    stage: "playing",
    pot,
    carriedOverPot: 0,
    sidePots: [],
    deck,
    communityCards,
    seats,
    ghostSeat,
    phaseIndex: 0,
    currentBet: 0,
    minRaise: state.ante * 2,
    openedThisRound: false,
    cardOffer: null,
    paidExtraPrompt: null,
    flipToBeat: null,
    pendingDrawSelection: [],
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
    showdown: null,
  };

  next = pushAnnouncement(
    next,
    `Hand #${state.handNumber}: ${variant.name}. Antes collected — Pot is $${pot}.`,
    "polite",
  );

  // Advance past the initial deal step into the first interactive phase
  return advancePhase(next);
}

/**
 * Computes exact main pot and side pots from seat contributions + any carried-over pot.
 */
export function computeSidePots(seats: SeatState[], totalPot: number): SidePot[] {
  const contributors = seats.filter((s) => s.totalContribution > 0);
  if (contributors.length === 0) {
    return [{ amount: totalPot, eligibleSeatIds: getActiveSeats(seats).map((s) => s.id), label: "Main Pot" }];
  }

  const levels = Array.from(new Set(contributors.map((s) => s.totalContribution))).sort(
    (a, b) => a - b,
  );
  const pots: SidePot[] = [];
  let prevLevel = 0;
  let accounted = 0;

  for (const level of levels) {
    const slice = level - prevLevel;
    const involved = contributors.filter((s) => s.totalContribution >= level);
    const amount = slice * involved.length;
    accounted += amount;
    const eligible = involved.filter((s) => !s.folded && !s.sittingOut).map((s) => s.id);

    if (eligible.length > 0 && amount > 0) {
      // Merge with previous pot if same eligible set
      const prev = pots[pots.length - 1];
      if (
        prev &&
        prev.eligibleSeatIds.length === eligible.length &&
        prev.eligibleSeatIds.every((id) => eligible.includes(id))
      ) {
        prev.amount += amount;
      } else {
        pots.push({
          amount,
          eligibleSeatIds: eligible,
          label: pots.length === 0 ? "Main Pot" : `Side Pot ${pots.length}`,
        });
      }
    }
    prevLevel = level;
  }

  // Add any carried-over pot remainder into the Main Pot
  const carryoverRemainder = Math.max(0, totalPot - accounted);
  if (carryoverRemainder > 0) {
    if (pots.length > 0) {
      pots[0].amount += carryoverRemainder;
    } else {
      pots.push({
        amount: carryoverRemainder,
        eligibleSeatIds: getActiveSeats(seats).map((s) => s.id),
        label: "Main Pot",
      });
    }
  }

  return pots;
}

/**
 * Advances to the next phase in the VariantDefinition's declarative `phases` list.
 */
export function advancePhase(state: TableState): TableState {
  const variant = getVariantById(state.variantId);
  const active = getActiveSeats(state.seats);

  // If only 1 player remains (everyone else folded), award pot immediately unless Ghost Seat can still contest!
  if (active.length <= 1 && !variant.ghostSeat?.enabled) {
    return resolveShowdown(state);
  }
  if (active.length === 0) {
    return resolveShowdown(state);
  }

  let nextIndex = state.phaseIndex + 1;
  let current: TableState = {
    ...state,
    currentBet: 0,
    minRaise: state.ante * 2,
    openedThisRound: false,
    cardOffer: null,
    paidExtraPrompt: null,
    flipToBeat: null,
    pendingDrawSelection: [],
    seats: state.seats.map((s) => ({
      ...s,
      currentBet: 0,
      hasActedThisRound: false,
    })),
  };

  while (nextIndex < variant.phases.length) {
    const step = variant.phases[nextIndex];
    current = { ...current, phaseIndex: nextIndex };

    if (step.type === "deal-card") {
      const deck = [...current.deck];
      const seats = current.seats.map((seat) => {
        if (seat.folded || seat.sittingOut) return seat;
        const added: Card[] = [];
        for (let i = 0; i < (step.count ?? 1); i++) {
          const c = deck.pop();
          if (c) added.push({ ...c, faceUp: Boolean(step.faceUp) });
        }
        return { ...seat, cards: [...seat.cards, ...added] };
      });
      current = pushAnnouncement(
        { ...current, deck, seats },
        `${step.label} dealt.`,
        "polite",
      );
      nextIndex++;
      continue;
    }

    if (step.type === "community-flip") {
      const communityCards = [...current.communityCards];
      const flippedNames: string[] = [];
      if (step.positions?.length) {
        for (const pos of step.positions) {
          const idx = communityCards.findIndex((c) => c.position === pos);
          if (idx >= 0) {
            communityCards[idx] = { ...communityCards[idx], faceUp: true };
            flippedNames.push(
              `${formatCrossPositionName(pos)} (${formatCardShort(communityCards[idx])})`,
            );
          }
        }
      } else {
        let toFlip = step.flipCount ?? 1;
        for (let i = 0; i < communityCards.length && toFlip > 0; i++) {
          if (!communityCards[i].faceUp) {
            communityCards[i] = { ...communityCards[i], faceUp: true };
            flippedNames.push(formatCardShort(communityCards[i]));
            toFlip--;
          }
        }
      }
      current = pushAnnouncement(
        { ...current, communityCards },
        `${step.label}: ${flippedNames.join(", ")}.`,
        "polite",
      );
      nextIndex++;
      continue;
    }

    if (step.type === "bet") {
      const eligible = getBettingEligibleSeats(current.seats);
      if (eligible.length <= 1) {
        nextIndex++;
        continue;
      }
      const firstActor = findNextSeatIndex(
        current.seats,
        current.dealerIndex,
        (s) => !s.folded && !s.sittingOut && !s.allIn && s.chips > 0,
      );
      return {
        ...current,
        currentTurnIndex: firstActor,
        turnDeadlineMs: Date.now() + TURN_TIMER_MS,
      };
    }

    if (step.type === "draw") {
      const firstActor = findNextSeatIndex(
        current.seats,
        current.dealerIndex,
        (s) => !s.folded && !s.sittingOut,
      );
      return {
        ...current,
        currentTurnIndex: firstActor,
        turnDeadlineMs: Date.now() + TURN_TIMER_MS,
      };
    }

    if (step.type === "choose-flip") {
      const firstActor = findNextSeatIndex(
        current.seats,
        current.dealerIndex,
        (s) => !s.folded && !s.sittingOut && s.cards.some((c) => !c.faceUp),
      );
      if (firstActor === -1) {
        nextIndex++;
        continue;
      }
      return {
        ...current,
        currentTurnIndex: firstActor,
        turnDeadlineMs: Date.now() + TURN_TIMER_MS,
      };
    }

    if (step.type === "flip-to-beat") {
      const firstActor = findNextSeatIndex(
        current.seats,
        current.dealerIndex,
        (s) => !s.folded && !s.sittingOut && s.cards.some((c) => !c.faceUp),
      );
      if (firstActor === -1) {
        nextIndex++;
        continue;
      }
      return {
        ...current,
        currentTurnIndex: firstActor,
        flipToBeat: {
          targetHand: null,
          targetSeatIndex: null,
          actedThisCycle: [],
        },
        turnDeadlineMs: Date.now() + TURN_TIMER_MS,
      };
    }

    if (step.type === "offer-up-card") {
      const deck = [...current.deck];
      const nextCard = deck.pop();
      const firstNeeding = findNextSeatIndex(
        current.seats,
        current.dealerIndex,
        (s) => !s.folded && !s.sittingOut,
      );
      if (!nextCard || firstNeeding === -1) {
        nextIndex++;
        continue;
      }
      const offeredCard: Card = { ...nextCard, faceUp: true };
      const activeCount = getActiveSeats(current.seats).length;
      const maxDeclines = variant.cardOffer?.maxDeclinesBeforeForced ?? 2;
      const mustTake = activeCount <= 1;
      const offeredState: TableState = {
        ...current,
        deck,
        currentTurnIndex: firstNeeding,
        cardOffer: {
          card: offeredCard,
          offeredToSeatIndex: firstNeeding,
          declines: 0,
          maxDeclines,
          mustTake,
          receivedThisRound: [],
          roundIndex: step.upCardRound ?? 1,
        },
        turnDeadlineMs: Date.now() + TURN_TIMER_MS,
      };
      return pushAnnouncement(
        offeredState,
        `Dealer offers ${formatCardShort(offeredCard)} to ${current.seats[firstNeeding].name}.`,
        "polite",
      );
    }

    if (step.type === "choose-line") {
      // Pre-select the stronger Cross line for every active player; pause for human confirmation
      const seats = current.seats.map((seat) => {
        if (seat.folded || seat.sittingOut) return seat;
        const evals = evaluateCrossLines(seat.cards, current.communityCards, variant.wildCards.ranks);
        return { ...seat, chosenLine: evals.bestLine };
      });
      const human = seats.find((s) => s.isHuman && !s.folded && !s.sittingOut);
      if (human) {
        return pushAnnouncement(
          {
            ...current,
            seats,
            currentTurnIndex: human.seatIndex,
            turnDeadlineMs: Date.now() + TURN_TIMER_MS,
          },
          "Choose your Cross Game line (Vertical or Horizontal) before showdown.",
          "assertive",
        );
      }
      return resolveShowdown({ ...current, seats });
    }

    if (step.type === "showdown") {
      return resolveShowdown(current);
    }

    nextIndex++;
  }

  return resolveShowdown(current);
}

/**
 * Checks whether the human/seat is allowed to open betting on this round (Pair to Open rule).
 */
export function canSeatOpenBetting(state: TableState, seatIndex: number): {
  allowed: boolean;
  reason?: string;
} {
  if (state.openedThisRound || state.currentBet > 0) {
    return { allowed: true };
  }
  const phase = getCurrentPhase(state);
  if (!phase || phase.type !== "bet" || !phase.minHandToOpen) {
    return { allowed: true };
  }
  const seat = state.seats[seatIndex];
  const variant = getVariantById(state.variantId);
  const evalHand = evaluateBestHand(seat.cards, variant.wildCards.ranks);
  if (evalHand.category >= phase.minHandToOpen) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: "Pair to Open: you need at least One Pair to place the opening bet.",
  };
}

export type BetAction =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  | { type: "raise"; amount: number } // total bet this round
  | { type: "all-in" };

export function applyBetAction(state: TableState, seatIndex: number, action: BetAction): TableState {
  if (state.stage !== "playing" || state.currentTurnIndex !== seatIndex) return state;
  const seat = state.seats[seatIndex];
  if (!seat || seat.folded || seat.sittingOut || seat.allIn) return state;

  let next = { ...state, seats: state.seats.map((s) => ({ ...s })) };
  const actor = next.seats[seatIndex];
  const toCall = Math.max(0, next.currentBet - actor.currentBet);

  if (action.type === "fold") {
    actor.folded = true;
    actor.hasActedThisRound = true;
    actor.lastAction = "Folded";
    next = pushAnnouncement(next, `${actor.name} folded.`, "polite");
  } else if (action.type === "check") {
    if (toCall > 0) return state;
    actor.hasActedThisRound = true;
    actor.lastAction = "Checked";
    next = pushAnnouncement(next, `${actor.name} checked.`, "polite");
  } else if (action.type === "call") {
    const paid = Math.min(actor.chips, toCall);
    actor.chips -= paid;
    actor.currentBet += paid;
    actor.totalContribution += paid;
    next.pot += paid;
    actor.hasActedThisRound = true;
    if (actor.chips === 0) {
      actor.allIn = true;
      actor.lastAction = `All-In ($${actor.currentBet})`;
      next = pushAnnouncement(
        next,
        `${actor.name} called ALL-IN for $${paid}!`,
        "assertive",
      );
    } else {
      actor.lastAction = `Called $${paid}`;
      next = pushAnnouncement(next, `${actor.name} called $${paid}.`, "polite");
    }
  } else if (action.type === "raise" || action.type === "all-in") {
    const openCheck = canSeatOpenBetting(next, seatIndex);
    if (!openCheck.allowed && toCall === 0) {
      return pushAnnouncement(next, openCheck.reason ?? "Cannot open betting.", "assertive");
    }

    const maxTotalBet = actor.currentBet + actor.chips;
    const targetBet =
      action.type === "all-in"
        ? maxTotalBet
        : Math.min(maxTotalBet, Math.max(next.currentBet + next.minRaise, action.amount));
    const added = Math.max(0, targetBet - actor.currentBet);
    actor.chips -= added;
    actor.currentBet += added;
    actor.totalContribution += added;
    next.pot += added;
    actor.hasActedThisRound = true;

    const prevBet = next.currentBet;
    if (actor.currentBet > next.currentBet) {
      next.minRaise = Math.max(next.minRaise, actor.currentBet - next.currentBet);
      next.currentBet = actor.currentBet;
      next.openedThisRound = true;
      // Everyone else must act again
      for (const s of next.seats) {
        if (s.seatIndex !== seatIndex && !s.folded && !s.allIn && !s.sittingOut) {
          s.hasActedThisRound = false;
        }
      }
    }

    if (actor.chips === 0) {
      actor.allIn = true;
      actor.lastAction = `All-In ($${actor.currentBet})`;
      next = pushAnnouncement(
        next,
        `${actor.name} pushed ALL-IN to $${actor.currentBet}!`,
        "assertive",
      );
    } else if (prevBet === 0) {
      actor.lastAction = `Bet $${actor.currentBet}`;
      next = pushAnnouncement(next, `${actor.name} bet $${actor.currentBet}.`, "polite");
    } else {
      actor.lastAction = `Raised to $${actor.currentBet}`;
      next = pushAnnouncement(
        next,
        `${actor.name} raised to $${actor.currentBet}.`,
        "polite",
      );
    }
  }

  // Update side pots & announce newly created side pots
  const prevPotCount = next.sidePots.length;
  const computedPots = computeSidePots(next.seats, next.pot);
  next.sidePots = computedPots;
  if (computedPots.length > 1 && computedPots.length > prevPotCount) {
    const latest = computedPots[computedPots.length - 1];
    next = pushAnnouncement(
      next,
      `${latest.label} created ($${latest.amount}, ${latest.eligibleSeatIds.length} players eligible).`,
      "assertive",
    );
  }

  // Check if hand ended by folds
  const active = getActiveSeats(next.seats);
  const variant = getVariantById(next.variantId);
  if (active.length <= 1 && !variant.ghostSeat?.enabled) {
    return resolveShowdown(next);
  }
  if (active.length === 0) {
    return resolveShowdown(next);
  }

  // Check if betting round is complete
  const remainingToAct = next.seats.filter(
    (s) =>
      !s.folded &&
      !s.sittingOut &&
      !s.allIn &&
      s.chips > 0 &&
      (!s.hasActedThisRound || s.currentBet < next.currentBet),
  );

  if (remainingToAct.length === 0) {
    return advancePhase(next);
  }

  const nextActor = findNextSeatIndex(
    next.seats,
    seatIndex,
    (s) =>
      !s.folded &&
      !s.sittingOut &&
      !s.allIn &&
      s.chips > 0 &&
      (!s.hasActedThisRound || s.currentBet < next.currentBet),
  );

  if (nextActor === -1) {
    return advancePhase(next);
  }

  return {
    ...next,
    currentTurnIndex: nextActor,
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };
}

/**
 * Draw phase (Five Card Draw / Pair-to-Open Trips-to-Win).
 */
export function applyDrawAction(
  state: TableState,
  seatIndex: number,
  discardCardIds: string[],
): TableState {
  if (state.stage !== "playing" || state.currentTurnIndex !== seatIndex) return state;
  const deck = [...state.deck];
  const seats = state.seats.map((s) => ({ ...s, cards: [...s.cards] }));
  const actor = seats[seatIndex];
  const discardSet = new Set(discardCardIds);
  const kept = actor.cards.filter((c) => !discardSet.has(c.id));
  const drawCount = actor.cards.length - kept.length;
  for (let i = 0; i < drawCount; i++) {
    const replacement = deck.pop();
    if (replacement) kept.push({ ...replacement, faceUp: false });
  }
  actor.cards = kept;
  actor.hasActedThisRound = true;
  actor.lastAction = drawCount === 0 ? "Stood pat" : `Drew ${drawCount}`;

  const next = pushAnnouncement(
    { ...state, deck, seats, pendingDrawSelection: [] },
    drawCount === 0 ? `${actor.name} stood pat.` : `${actor.name} drew ${drawCount} card${drawCount > 1 ? "s" : ""}.`,
    "polite",
  );

  const nextActor = findNextSeatIndex(
    next.seats,
    seatIndex,
    (s) => !s.folded && !s.sittingOut && !s.hasActedThisRound,
  );
  if (nextActor === -1) {
    return advancePhase(next);
  }
  return {
    ...next,
    currentTurnIndex: nextActor,
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };
}

/**
 * Roll Your Own: player chooses one face-down card to flip face up (public for rest of hand).
 */
export function applyChooseFlipAction(
  state: TableState,
  seatIndex: number,
  cardId: string,
): TableState {
  if (state.stage !== "playing" || state.currentTurnIndex !== seatIndex) return state;
  const seats = state.seats.map((s) => ({ ...s, cards: s.cards.map((c) => ({ ...c })) }));
  const actor = seats[seatIndex];
  const card = actor.cards.find((c) => c.id === cardId && !c.faceUp);
  if (!card) return state;

  card.faceUp = true;
  actor.hasActedThisRound = true;
  actor.lastAction = `Rolled ${formatCardShort(card)}`;

  const next = pushAnnouncement(
    { ...state, seats },
    `${actor.name} rolled ${formatCardShort(card)} face up.`,
    "polite",
  );

  const nextActor = findNextSeatIndex(
    next.seats,
    seatIndex,
    (s) => !s.folded && !s.sittingOut && !s.hasActedThisRound && s.cards.some((c) => !c.faceUp),
  );
  if (nextActor === -1) {
    return advancePhase(next);
  }
  return {
    ...next,
    currentTurnIndex: nextActor,
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };
}

/**
 * Nighttime Baseball & No Peeky Rafiki: flip one face-down card face up.
 */
export function applyFlipToBeatAction(
  state: TableState,
  seatIndex: number,
  cardId?: string,
): TableState {
  if (state.stage !== "playing" || state.currentTurnIndex !== seatIndex || state.paidExtraPrompt) {
    return state;
  }
  const variant = getVariantById(state.variantId);
  const seats = state.seats.map((s) => ({ ...s, cards: s.cards.map((c) => ({ ...c })) }));
  const actor = seats[seatIndex];
  const downCards = actor.cards.filter((c) => !c.faceUp);
  if (downCards.length === 0) {
    return finishFlipTurn(state, seatIndex);
  }

  const chosen =
    (cardId ? downCards.find((c) => c.id === cardId) : undefined) ?? downCards[0];
  chosen.faceUp = true;
  chosen.noPeek = false;
  actor.lastAction = `Flipped ${formatCardShort(chosen)}`;

  const visibleCards = actor.cards.filter((c) => c.faceUp);
  const visibleEval = evaluateBestHand(visibleCards, variant.wildCards.ranks);
  const ftb = state.flipToBeat ?? {
    targetHand: null,
    targetSeatIndex: null,
    actedThisCycle: [],
  };

  let next: TableState = { ...state, seats };
  next = pushAnnouncement(
    next,
    `${actor.name} flipped ${formatCardShort(chosen)} (${visibleEval.description}).`,
    "polite",
  );

  // Check paid extra action (4 in Nighttime Baseball!)
  const extraRule = variant.paidExtraActions.find((r) => r.triggerRank === chosen.rank);
  if (extraRule && next.deck.length > 0 && actor.chips >= state.ante * extraRule.costMultiplierOfAnte) {
    const cost = state.ante * extraRule.costMultiplierOfAnte;
    return {
      ...next,
      paidExtraPrompt: {
        seatIndex,
        triggerCard: chosen,
        cost,
        label: extraRule.label,
        description: extraRule.description,
      },
      turnDeadlineMs: Date.now() + TURN_TIMER_MS,
    };
  }

  return continueAfterFlip(next, seatIndex, visibleEval, ftb);
}

export function applyPaidExtraAction(
  state: TableState,
  seatIndex: number,
  accept: boolean,
): TableState {
  const prompt = state.paidExtraPrompt;
  if (!prompt || prompt.seatIndex !== seatIndex) return state;

  const variant = getVariantById(state.variantId);
  const deck = [...state.deck];
  const seats = state.seats.map((s) => ({ ...s, cards: s.cards.map((c) => ({ ...c })) }));
  const actor = seats[seatIndex];
  let pot = state.pot;

  let next: TableState = { ...state, paidExtraPrompt: null };

  if (accept && actor.chips >= prompt.cost && deck.length > 0) {
    actor.chips -= prompt.cost;
    actor.totalContribution += prompt.cost;
    pot += prompt.cost;
    const bonus = deck.pop()!;
    actor.cards.push({ ...bonus, faceUp: false, noPeek: variant.privateCards.noPeek });
    actor.lastAction = `Bought bonus card ($${prompt.cost})`;
    next = pushAnnouncement(
      { ...next, deck, seats, pot },
      `${actor.name} paid $${prompt.cost} for a bonus face-down card!`,
      "polite",
    );
  } else {
    next = pushAnnouncement(
      next,
      `${actor.name} declined the bonus card.`,
      "polite",
    );
  }

  const visibleCards = next.seats[seatIndex].cards.filter((c) => c.faceUp);
  const visibleEval = evaluateBestHand(visibleCards, variant.wildCards.ranks);
  const ftb = next.flipToBeat ?? {
    targetHand: null,
    targetSeatIndex: null,
    actedThisCycle: [],
  };

  return continueAfterFlip(next, seatIndex, visibleEval, ftb);
}

function continueAfterFlip(
  state: TableState,
  seatIndex: number,
  visibleEval: EvaluatedHand,
  ftb: NonNullable<TableState["flipToBeat"]>,
): TableState {
  const actor = state.seats[seatIndex];
  const remainingDown = actor.cards.filter((c) => !c.faceUp).length;

  // First player in cycle sets the target with 1 flip
  if (!ftb.targetHand) {
    const updated: TableState = {
      ...state,
      flipToBeat: {
        targetHand: visibleEval,
        targetSeatIndex: seatIndex,
        actedThisCycle: [...ftb.actedThisCycle, actor.id],
      },
    };
    return finishFlipTurn(updated, seatIndex);
  }

  // Subsequent players beat the target OR run out of face-down cards
  if (compareHands(visibleEval, ftb.targetHand) > 0 || remainingDown === 0) {
    const beatIt = compareHands(visibleEval, ftb.targetHand) > 0;
    const updated: TableState = {
      ...state,
      flipToBeat: {
        targetHand: beatIt ? visibleEval : ftb.targetHand,
        targetSeatIndex: beatIt ? seatIndex : ftb.targetSeatIndex,
        actedThisCycle: [...ftb.actedThisCycle, actor.id],
      },
    };
    return finishFlipTurn(updated, seatIndex);
  }

  // Still needs to flip again to beat the leading board
  return {
    ...state,
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };
}

function finishFlipTurn(state: TableState, seatIndex: number): TableState {
  const actedSet = new Set(state.flipToBeat?.actedThisCycle ?? []);
  actedSet.add(state.seats[seatIndex].id);

  const nextActor = findNextSeatIndex(
    state.seats,
    seatIndex,
    (s) =>
      !s.folded &&
      !s.sittingOut &&
      !actedSet.has(s.id) &&
      s.cards.some((c) => !c.faceUp),
  );

  if (nextActor === -1) {
    return advancePhase(state);
  }

  return {
    ...state,
    flipToBeat: {
      targetHand: state.flipToBeat?.targetHand ?? null,
      targetSeatIndex: state.flipToBeat?.targetSeatIndex ?? null,
      actedThisCycle: Array.from(actedSet),
    },
    currentTurnIndex: nextActor,
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };
}

/**
 * Do You Want This Card?: Take or Decline the dealer's offered face-up card.
 */
export function applyCardOfferAction(
  state: TableState,
  seatIndex: number,
  decision: "take" | "decline",
): TableState {
  const offer = state.cardOffer;
  if (!offer || offer.offeredToSeatIndex !== seatIndex) return state;

  const actualDecision = offer.mustTake ? "take" : decision;
  const seats = state.seats.map((s) => ({ ...s, cards: [...s.cards] }));
  const actor = seats[seatIndex];

  if (actualDecision === "take") {
    actor.cards.push({ ...offer.card, faceUp: true });
    actor.lastAction = `Took ${formatCardShort(offer.card)}`;
    const received = [...offer.receivedThisRound, actor.id];

    let next = pushAnnouncement(
      { ...state, seats },
      `${actor.name} took ${formatCardShort(offer.card)} face up.`,
      "polite",
    );

    const needingSeats = next.seats.filter(
      (s) => !s.folded && !s.sittingOut && !received.includes(s.id),
    );
    if (needingSeats.length === 0) {
      return advancePhase({ ...next, cardOffer: null });
    }

    // Restart offers at the next player needing a face-up card; declines reset to 0
    const nextNeedingIdx = findNextSeatIndex(
      next.seats,
      seatIndex,
      (s) => !s.folded && !s.sittingOut && !received.includes(s.id),
    );
    const deck = [...next.deck];
    const nextCard = deck.pop();
    if (!nextCard || nextNeedingIdx === -1) {
      return advancePhase({ ...next, cardOffer: null });
    }
    const offeredCard: Card = { ...nextCard, faceUp: true };
    const mustTake = needingSeats.length <= 1;

    next = {
      ...next,
      deck,
      currentTurnIndex: nextNeedingIdx,
      cardOffer: {
        card: offeredCard,
        offeredToSeatIndex: nextNeedingIdx,
        declines: 0,
        maxDeclines: offer.maxDeclines,
        mustTake,
        receivedThisRound: received,
        roundIndex: offer.roundIndex,
      },
      turnDeadlineMs: Date.now() + TURN_TIMER_MS,
    };

    return pushAnnouncement(
      next,
      `Dealer offers ${formatCardShort(offeredCard)} to ${next.seats[nextNeedingIdx].name}.`,
      "polite",
    );
  }

  // Declined: pass same card to next player needing an up-card
  actor.lastAction = `Declined ${formatCardShort(offer.card)}`;
  const nextDeclines = offer.declines + 1;
  const needingSeats = seats.filter(
    (s) => !s.folded && !s.sittingOut && !offer.receivedThisRound.includes(s.id),
  );
  const nextNeedingIdx = findNextSeatIndex(
    seats,
    seatIndex,
    (s) => !s.folded && !s.sittingOut && !offer.receivedThisRound.includes(s.id),
  );

  const mustTake = nextDeclines >= offer.maxDeclines || needingSeats.length <= 1;

  let next: TableState = {
    ...state,
    seats,
    currentTurnIndex: nextNeedingIdx,
    cardOffer: {
      ...offer,
      offeredToSeatIndex: nextNeedingIdx,
      declines: nextDeclines,
      mustTake,
    },
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };

  next = pushAnnouncement(
    next,
    `${actor.name} declined ${formatCardShort(offer.card)} (${nextDeclines}/${offer.maxDeclines} declines). Passed to ${seats[nextNeedingIdx].name}${mustTake ? " — must take!" : "."}`,
    mustTake ? "assertive" : "polite",
  );

  return next;
}

/**
 * Cross Game: confirm chosen line (Vertical or Horizontal) and proceed to showdown.
 */
export function applyCrossLineChoice(
  state: TableState,
  seatIndex: number,
  line: "vertical" | "horizontal",
): TableState {
  const seats = state.seats.map((s) =>
    s.seatIndex === seatIndex ? { ...s, chosenLine: line } : s,
  );
  return resolveShowdown({ ...state, seats });
}

/**
 * Turn timer expiry: safely resolves turn and announces accessibly.
 */
export function handleTurnTimeout(state: TableState): TableState {
  if (state.stage !== "playing") return state;
  const idx = state.currentTurnIndex;
  const actor = state.seats[idx];
  if (!actor) return state;

  if (state.paidExtraPrompt && state.paidExtraPrompt.seatIndex === idx) {
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — declined bonus card.`,
      "assertive",
    );
    return applyPaidExtraAction(ann, idx, false);
  }

  const phase = getCurrentPhase(state);
  if (!phase) return state;

  if (phase.type === "bet") {
    const toCall = Math.max(0, state.currentBet - actor.currentBet);
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — auto-${toCall === 0 ? "checked" : "folded"}.`,
      "assertive",
    );
    return applyBetAction(ann, idx, toCall === 0 ? { type: "check" } : { type: "fold" });
  }
  if (phase.type === "draw") {
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — stood pat.`,
      "assertive",
    );
    return applyDrawAction(ann, idx, []);
  }
  if (phase.type === "choose-flip") {
    const down = actor.cards.find((c) => !c.faceUp);
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — auto-rolled a card.`,
      "assertive",
    );
    return down ? applyChooseFlipAction(ann, idx, down.id) : advancePhase(ann);
  }
  if (phase.type === "flip-to-beat") {
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — auto-flipped a card.`,
      "assertive",
    );
    return applyFlipToBeatAction(ann, idx);
  }
  if (phase.type === "offer-up-card") {
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — auto-${state.cardOffer?.mustTake ? "took" : "declined"} offered card.`,
      "assertive",
    );
    return applyCardOfferAction(ann, idx, state.cardOffer?.mustTake ? "take" : "decline");
  }
  if (phase.type === "choose-line") {
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — locked in best Cross line.`,
      "assertive",
    );
    return applyCrossLineChoice(ann, idx, actor.chosenLine ?? "vertical");
  }
  return state;
}

/**
 * Resolves showdown across all variants: standard high, wild cards, lowest-spade-in-hole split,
 * Trips-to-Win pot carryover, Cross Game lines, side pots, and Ghost Seat reveal/carryover/sit-out.
 */
export function resolveShowdown(state: TableState): TableState {
  const variant = getVariantById(state.variantId);
  const seats = state.seats.map((s) => ({ ...s, cards: s.cards.map((c) => ({ ...c })) }));
  const active = seats.filter((s) => !s.folded && !s.sittingOut);
  const explanations: string[] = [];

  // Record lowest hole spade BEFORE flipping all cards face up for display
  const holeSpadeBySeat = new Map<string, Card | null>();
  for (const s of active) {
    holeSpadeBySeat.set(s.id, findLowestHoleSpade(s.cards));
  }

  // Reveal all active players' cards and community cards
  const communityCards = state.communityCards.map((c) => ({ ...c, faceUp: true }));
  for (const s of active) {
    s.cards = s.cards.map((c) => ({ ...c, faceUp: true, noPeek: false }));
  }

  // Evaluate each active seat
  const evalBySeat = new Map<string, EvaluatedHand>();
  for (const s of active) {
    let evaluated: EvaluatedHand;
    if (variant.handRanking.chooseLine === "cross") {
      const cross = evaluateCrossLines(s.cards, communityCards, variant.wildCards.ranks);
      const line = s.chosenLine ?? cross.bestLine;
      s.chosenLine = line;
      evaluated = line === "vertical" ? cross.vertical : cross.horizontal;
    } else if (variant.communityCards.layout === "line") {
      evaluated = evaluateBestHand([...s.cards, ...communityCards], variant.wildCards.ranks);
    } else {
      evaluated = evaluateBestHand(s.cards, variant.wildCards.ranks);
    }
    evalBySeat.set(s.id, evaluated);
  }

  // Ghost Seat evaluation (Nighttime Baseball Extended)
  const ghostSeat = state.ghostSeat
    ? {
        ...state.ghostSeat,
        cards: state.ghostSeat.cards.map((c) => ({ ...c, faceUp: true })),
        revealed: true,
      }
    : null;

  let ghostWon = false;
  if (ghostSeat && variant.ghostSeat?.enabled) {
    const ghostEval = evaluateBestHand(ghostSeat.cards, variant.wildCards.ranks);
    ghostSeat.evaluated = ghostEval;
    const bestPlayerEval = active
      .map((s) => evalBySeat.get(s.id)!)
      .sort((a, b) => compareHands(b, a))[0];

    const ghostWildNote = ghostEval.wildExplanation
      ? ` (${ghostEval.wildExplanation})`
      : "";
    explanations.push(
      `Ghost Seat revealed ${ghostEval.description}${ghostWildNote}.`,
    );

    if (!bestPlayerEval || compareHands(ghostEval, bestPlayerEval) > 0) {
      ghostWon = true;
      ghostSeat.wonHand = true;
    } else {
      ghostSeat.wonHand = false;
    }
  }

  // Case A: Ghost Seat won -> carry pot over, folded players sit out next hand!
  if (ghostWon && ghostSeat) {
    const foldedNames = seats
      .filter((s) => s.folded && !s.sittingOut)
      .map((s) => s.name);

    const updatedSeats = seats.map((s) => ({
      ...s,
      satOutByGhost: s.folded && !s.sittingOut,
    }));

    explanations.push(
      `The Ghost Seat won the hand! The $${state.pot} pot carries over into a restarted hand of ${variant.name}.`,
    );
    if (foldedNames.length > 0) {
      explanations.push(
        `Folded players sitting out the restarted hand: ${foldedNames.join(", ")}.`,
      );
    }

    const seatSummaries: ShowdownSeatSummary[] = active.map((s) => ({
      seatId: s.id,
      seatName: s.name,
      evaluated: evalBySeat.get(s.id)!,
      lowestHoleSpade: holeSpadeBySeat.get(s.id) ?? null,
      chosenLine: s.chosenLine,
      wonAmount: 0,
      winReason: [],
    }));

    let next: TableState = {
      ...state,
      stage: "showdown",
      seats: updatedSeats,
      communityCards,
      ghostSeat,
      carriedOverPot: state.pot,
      turnDeadlineMs: null,
      showdown: {
        headline: `Ghost Seat Wins! $${state.pot} Pot Carries Over`,
        explanations,
        potCarriedOver: state.pot,
        ghostWon: true,
        satOutNextHandNames: foldedNames,
        seatSummaries,
        humanOutcome: "carryover",
        failureInsight: updatedSeats[0].satOutByGhost
          ? "You folded before a Ghost win, so you sit out the restarted hand."
          : "Ghost Seat beat the table—stay sharp for the carried-over pot!",
      },
    };

    next = pushAnnouncement(
      next,
      `Ghost Seat revealed ${ghostSeat.evaluated?.description} and won! $${state.pot} pot carries over.${foldedNames.length ? ` Sitting out next hand: ${foldedNames.join(", ")}.` : ""}`,
      "assertive",
    );
    return next;
  }

  // Case B: Everyone folded except 1 player (no showdown needed)
  if (active.length === 1) {
    const winner = active[0];
    winner.chips += state.pot;
    const winMsg = `${winner.name} won $${state.pot} uncontested (all other players folded).`;
    explanations.push(winMsg);

    const seatSummaries: ShowdownSeatSummary[] = [
      {
        seatId: winner.id,
        seatName: winner.name,
        evaluated: evalBySeat.get(winner.id)!,
        lowestHoleSpade: holeSpadeBySeat.get(winner.id) ?? null,
        chosenLine: winner.chosenLine,
        wonAmount: state.pot,
        winReason: ["Uncontested pot"],
      },
    ];

    const human = seats[0];
    return pushAnnouncement(
      {
        ...state,
        stage: "showdown",
        seats: seats.map((s) => ({ ...s, satOutByGhost: false })),
        communityCards,
        ghostSeat,
        carriedOverPot: 0,
        turnDeadlineMs: null,
        showdown: {
          headline: `${winner.name} Wins $${state.pot}`,
          explanations,
          potCarriedOver: 0,
          ghostWon: false,
          satOutNextHandNames: [],
          seatSummaries,
          humanOutcome: winner.isHuman ? "won" : human.folded ? "folded" : "lost",
          failureInsight: winner.isHuman
            ? undefined
            : "Everyone folded to the aggressor—consider defending stronger draws.",
        },
      },
      winMsg,
      "assertive",
    );
  }

  // Case C: Minimum Hand to Win qualifier (Five Card Draw: Trips to Win)
  if (variant.handRanking.minHandToWin) {
    const qualifiers = active.filter(
      (s) => (evalBySeat.get(s.id)?.category ?? 0) >= variant.handRanking.minHandToWin!,
    );
    if (qualifiers.length === 0) {
      explanations.push(
        `No player reached Three of a Kind to qualify at showdown. The entire $${state.pot} pot carries over to the next hand!`,
      );
      const seatSummaries: ShowdownSeatSummary[] = active.map((s) => ({
        seatId: s.id,
        seatName: s.name,
        evaluated: evalBySeat.get(s.id)!,
        lowestHoleSpade: null,
        wonAmount: 0,
        winReason: [],
      }));
      return pushAnnouncement(
        {
          ...state,
          stage: "showdown",
          seats: seats.map((s) => ({ ...s, satOutByGhost: false })),
          communityCards,
          ghostSeat,
          carriedOverPot: state.pot,
          turnDeadlineMs: null,
          showdown: {
            headline: `No Trips Qualifier — $${state.pot} Carries Over`,
            explanations,
            potCarriedOver: state.pot,
            ghostWon: false,
            satOutNextHandNames: [],
            seatSummaries,
            humanOutcome: "carryover",
            failureInsight:
              "You need Three of a Kind or better to claim this pot—draw aggressively for trips.",
          },
        },
        `No player qualified with Three of a Kind. $${state.pot} carries over.`,
        "assertive",
      );
    }
  }

  // Case D: Distribute Main Pot & Side Pots (supporting High-only AND Lowest-Spade-in-Hole Split)
  const pots = computeSidePots(seats, state.pot);
  const wonBySeat = new Map<string, number>();
  const reasonsBySeat = new Map<string, string[]>();

  const awardChips = (seatId: string, amount: number, reason: string) => {
    wonBySeat.set(seatId, (wonBySeat.get(seatId) ?? 0) + amount);
    const list = reasonsBySeat.get(seatId) ?? [];
    list.push(reason);
    reasonsBySeat.set(seatId, list);
  };

  for (const potItem of pots) {
    const eligibleSeats = active.filter((s) => potItem.eligibleSeatIds.includes(s.id));
    if (eligibleSeats.length === 0) continue;

    // Filter by minHandToWin if applicable
    const highPool = variant.handRanking.minHandToWin
      ? eligibleSeats.filter(
          (s) => (evalBySeat.get(s.id)?.category ?? 0) >= variant.handRanking.minHandToWin!,
        )
      : eligibleSeats;

    // Find high hand winner(s)
    let bestHighEval: EvaluatedHand | null = null;
    let highWinners: SeatState[] = [];
    for (const s of highPool) {
      const ev = evalBySeat.get(s.id)!;
      if (!bestHighEval || compareHands(ev, bestHighEval) > 0) {
        bestHighEval = ev;
        highWinners = [s];
      } else if (compareHands(ev, bestHighEval) === 0) {
        highWinners.push(s);
      }
    }

    // Check Lowest Spade in the Hole split
    let spadeWinner: SeatState | null = null;
    let lowestSpadeCard: Card | null = null;
    if (variant.splitPot.type === "lowest-spade-hole") {
      for (const s of eligibleSeats) {
        const sp = holeSpadeBySeat.get(s.id);
        if (sp && (!lowestSpadeCard || sp.rank < lowestSpadeCard.rank)) {
          lowestSpadeCard = sp;
          spadeWinner = s;
        }
      }
    }

    if (variant.splitPot.type === "lowest-spade-hole" && spadeWinner && lowestSpadeCard) {
      const highHalf = Math.ceil(potItem.amount / 2);
      const lowHalf = potItem.amount - highHalf;

      // Distribute high half
      const highShare = Math.floor(highHalf / highWinners.length);
      let highRem = highHalf - highShare * highWinners.length;
      for (const w of highWinners) {
        const extra = highRem > 0 ? 1 : 0;
        if (highRem > 0) highRem--;
        awardChips(w.id, highShare + extra, `High Hand (${bestHighEval!.description})`);
      }

      // Distribute low spade half
      awardChips(
        spadeWinner.id,
        lowHalf,
        `Lowest Hole Spade (${formatCardShort(lowestSpadeCard)})`,
      );

      if (highWinners.length === 1 && highWinners[0].id === spadeWinner.id) {
        explanations.push(
          `${potItem.label} ($${potItem.amount}): ${spadeWinner.name} SCOOPED both halves — High Hand (${bestHighEval!.description}) and Lowest Hole Spade (${formatCardShort(lowestSpadeCard)}).`,
        );
      } else {
        explanations.push(
          `${potItem.label} ($${potItem.amount}) split: ${highWinners.map((w) => w.name).join(" & ")} won $${highHalf} with ${bestHighEval!.description}; ${spadeWinner.name} won $${lowHalf} with the lowest hidden spade (${formatCardShort(lowestSpadeCard)}).`,
        );
      }
    } else {
      if (variant.splitPot.type === "lowest-spade-hole") {
        explanations.push(
          `No player held a spade face down in the hole — the High Hand scoops the full ${potItem.label}.`,
        );
      }
      const share = Math.floor(potItem.amount / highWinners.length);
      let rem = potItem.amount - share * highWinners.length;
      for (const w of highWinners) {
        const extra = rem > 0 ? 1 : 0;
        if (rem > 0) rem--;
        awardChips(w.id, share + extra, bestHighEval!.description);
      }
      const wildNote = bestHighEval?.wildExplanation
        ? ` — Wilds: ${bestHighEval.wildExplanation}`
        : "";
      explanations.push(
        `${potItem.label} ($${potItem.amount}): ${highWinners.map((w) => w.name).join(" & ")} won with ${bestHighEval!.description}${wildNote}.`,
      );
    }
  }

  // Apply chip winnings
  for (const s of seats) {
    const won = wonBySeat.get(s.id) ?? 0;
    if (won > 0) s.chips += won;
  }

  // Add plain-text wild card notes for any player whose wilds played a role
  if (variant.wildCards.ranks.length > 0) {
    for (const s of active) {
      const ev = evalBySeat.get(s.id);
      if (ev?.wildExplanation) {
        explanations.push(`${s.name}'s wilds: ${ev.wildExplanation}.`);
      }
    }
  }

  const seatSummaries: ShowdownSeatSummary[] = active
    .map((s) => ({
      seatId: s.id,
      seatName: s.name,
      evaluated: evalBySeat.get(s.id)!,
      lowestHoleSpade: holeSpadeBySeat.get(s.id) ?? null,
      chosenLine: s.chosenLine,
      wonAmount: wonBySeat.get(s.id) ?? 0,
      winReason: reasonsBySeat.get(s.id) ?? [],
    }))
    .sort((a, b) => b.wonAmount - a.wonAmount || compareHands(b.evaluated, a.evaluated));

  const human = seats[0];
  const humanWon = wonBySeat.get(human.id) ?? 0;
  const topWinner = seatSummaries[0];
  const humanOutcome = human.folded
    ? "folded"
    : humanWon >= state.pot
      ? "won"
      : humanWon > 0
        ? "split"
        : "lost";

  const headline =
    humanOutcome === "won"
      ? `You Won $${humanWon}!`
      : humanOutcome === "split"
        ? `Split Pot — You Won $${humanWon}`
        : `${topWinner.seatName} Wins $${topWinner.wonAmount}`;

  let failureInsight: string | undefined;
  if (humanOutcome === "lost") {
    const humanEval = evalBySeat.get(human.id);
    failureInsight = `Your ${humanEval?.description ?? "hand"} fell to ${topWinner.seatName}'s ${topWinner.evaluated.description}.`;
  } else if (humanOutcome === "folded") {
    failureInsight = `${topWinner.seatName} took the pot with ${topWinner.evaluated.description}.`;
  }

  return pushAnnouncement(
    {
      ...state,
      stage: "showdown",
      seats: seats.map((s) => ({ ...s, satOutByGhost: false })),
      communityCards,
      ghostSeat,
      sidePots: pots,
      carriedOverPot: 0,
      turnDeadlineMs: null,
      showdown: {
        headline,
        explanations,
        potCarriedOver: 0,
        ghostWon: false,
        satOutNextHandNames: [],
        seatSummaries,
        humanOutcome,
        failureInsight,
      },
    },
    `${headline}. ${explanations[0] ?? ""}`,
    "assertive",
  );
}

/**
 * Prepares the next hand: rotates dealer (unless Ghost Seat carryover restarts the same variant!).
 */
export function startNextHand(state: TableState): TableState {
  const ghostRestart = Boolean(state.showdown?.ghostWon && state.carriedOverPot > 0);
  const nextHandNumber = state.handNumber + 1;

  // If human ran out of chips and no carryover, allow instant rebuy in solo mode
  const seats = state.seats.map((s) => {
    if (s.isHuman && s.chips <= 0 && !ghostRestart) {
      return { ...s, chips: STARTING_STACK, sittingOut: false, satOutByGhost: false };
    }
    return s;
  });

  if (ghostRestart) {
    // Restart Nighttime Baseball Extended directly with carried-over pot & folded sit-outs
    const restarted: TableState = {
      ...state,
      handNumber: nextHandNumber,
      seats,
      stage: "ante-banner",
      showdown: null,
    };
    return pushAnnouncement(
      restarted,
      `Restarting ${getVariantById(state.variantId).name} with $${state.carriedOverPot} carried-over pot!`,
      "assertive",
    );
  }

  const nextDealer = (state.dealerIndex + 1) % seats.length;
  const nextState: TableState = {
    ...state,
    handNumber: nextHandNumber,
    dealerIndex: nextDealer,
    seats: seats.map((s) => ({
      ...s,
      cards: [],
      folded: false,
      allIn: false,
      sittingOut: false,
      satOutByGhost: false,
      currentBet: 0,
      totalContribution: 0,
      hasActedThisRound: false,
      lastAction: undefined,
      chosenLine: undefined,
    })),
    communityCards: [],
    ghostSeat: null,
    pot: 0,
    sidePots: [],
    cardOffer: null,
    paidExtraPrompt: null,
    flipToBeat: null,
    showdown: null,
    stage: "variant-pick",
  };

  if (state.isDailyChallenge && state.dailySeed) {
    const dailyVariant = getDailyVariantForHand(state.dailySeed, nextHandNumber);
    return selectDealerVariant(nextState, dailyVariant);
  }

  // If a CPU is the new dealer, pick a playable variant automatically
  if (nextState.seats[nextDealer].isCpu) {
    const pick = PLAYABLE_VARIANTS[Math.floor(Math.random() * PLAYABLE_VARIANTS.length)];
    return selectDealerVariant(nextState, pick.id);
  }

  return pushAnnouncement(
    nextState,
    `Hand #${nextHandNumber}: You are the Dealer — pick the variant!`,
    "polite",
  );
}

/**
 * Executes a single CPU decision for the active seat across ANY phase type.
 */
export function runCpuStep(state: TableState): TableState {
  if (state.stage !== "playing") return state;
  const idx = state.currentTurnIndex;
  const seat = state.seats[idx];
  if (!seat || !seat.isCpu) return state;

  const variant = getVariantById(state.variantId);
  const persona =
    CPU_PERSONAS.find((p) => p.difficulty === seat.difficulty) ?? CPU_PERSONAS[1];

  // Paid extra action (4 in Nighttime Baseball)
  if (state.paidExtraPrompt && state.paidExtraPrompt.seatIndex === idx) {
    const shouldBuy = seat.chips >= state.paidExtraPrompt.cost * 3 && Math.random() < 0.72;
    return applyPaidExtraAction(state, idx, shouldBuy);
  }

  const phase = getCurrentPhase(state);
  if (!phase) return state;

  if (phase.type === "choose-flip") {
    const down = seat.cards.filter((c) => !c.faceUp);
    if (down.length === 0) return advancePhase(state);
    // If Spade Split, protect lowest face-down spade!
    let candidates = down;
    if (variant.splitPot.type === "lowest-spade-hole") {
      const lowSpade = findLowestHoleSpade(seat.cards);
      if (lowSpade && down.length > 1) {
        candidates = down.filter((c) => c.id !== lowSpade.id);
      }
    }
    // Roll a middle-strength card to disguise monsters
    const sorted = [...candidates].sort((a, b) => a.rank - b.rank);
    const pick = sorted[Math.floor(sorted.length / 2)] ?? candidates[0];
    return applyChooseFlipAction(state, idx, pick.id);
  }

  if (phase.type === "flip-to-beat") {
    return applyFlipToBeatAction(state, idx);
  }

  if (phase.type === "offer-up-card" && state.cardOffer) {
    if (state.cardOffer.mustTake) {
      return applyCardOfferAction(state, idx, "take");
    }
    const offered = state.cardOffer.card;
    const matchesExisting = seat.cards.some((c) => c.rank === offered.rank);
    const highCard = offered.rank >= 11;
    const wants = matchesExisting || (highCard && Math.random() < 0.65);
    return applyCardOfferAction(state, idx, wants ? "take" : "decline");
  }

  if (phase.type === "draw") {
    const ev = evaluateBestHand(seat.cards, variant.wildCards.ranks);
    if (ev.category >= 4) {
      return applyDrawAction(state, idx, []);
    }
    const rankCounts = new Map<number, number>();
    for (const c of seat.cards) {
      rankCounts.set(c.rank, (rankCounts.get(c.rank) ?? 0) + 1);
    }
    const discards = seat.cards
      .filter((c) => (rankCounts.get(c.rank) ?? 0) === 1 && c.rank < 12)
      .slice(0, 3)
      .map((c) => c.id);
    return applyDrawAction(state, idx, discards);
  }

  if (phase.type === "bet") {
    const visibleBoard = state.communityCards.filter((c) => c.faceUp);
    const knownCards = seat.cards.filter((c) => !c.noPeek);
    const evalHand = evaluateBestHand([...knownCards, ...visibleBoard], variant.wildCards.ranks);
    const strength = Math.min(1, evalHand.category / 5 + (evalHand.score[1] ?? 7) / 40);
    const toCall = Math.max(0, state.currentBet - seat.currentBet);
    const canOpen = canSeatOpenBetting(state, idx).allowed;
    const roll = Math.random();

    // Protect against folding in Nighttime Baseball Extended if we have a decent hand
    const foldResistance = variant.ghostSeat?.enabled ? 0.15 : 0;

    if (toCall === 0) {
      if (canOpen && (strength > persona.tightness + 0.15 || roll < persona.bluffRate)) {
        const betSize = Math.min(
          seat.chips,
          Math.max(state.ante * 2, Math.round(state.pot * (0.35 + persona.aggression * 0.4))),
        );
        if (betSize >= seat.chips) {
          return applyBetAction(state, idx, { type: "all-in" });
        }
        return applyBetAction(state, idx, { type: "raise", amount: seat.currentBet + betSize });
      }
      return applyBetAction(state, idx, { type: "check" });
    }

    const potOdds = toCall / Math.max(1, state.pot + toCall);
    if (strength + foldResistance < potOdds * persona.tightness && roll > persona.bluffRate) {
      return applyBetAction(state, idx, { type: "fold" });
    }

    if (
      strength > 0.65 &&
      roll < persona.aggression * 0.6 &&
      seat.chips > toCall + state.minRaise
    ) {
      const raiseTarget = Math.min(
        seat.currentBet + seat.chips,
        state.currentBet + Math.max(state.minRaise, Math.round(state.pot * 0.5)),
      );
      return applyBetAction(state, idx, { type: "raise", amount: raiseTarget });
    }

    return applyBetAction(state, idx, { type: "call" });
  }

  return advancePhase(state);
}
