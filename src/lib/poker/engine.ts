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
  PurchaseMarketSlot,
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
export const CHIP_INCREMENT = 5;
export const DEFAULT_ANTE = 5;
export const MAX_CPU_PLAYERS = 5;
export const TURN_TIMER_MS = 25000;

export const DEFAULT_LOCAL_CPU_DIFFICULTIES: CpuDifficulty[] = [
  "rookie",
  "casual",
  "tight",
  "aggressive",
  "shark",
];

/** Rounds any monetary amount to an increment of $5. */
export function roundToChipIncrement(amount: number): number {
  if (amount <= 0) return 0;
  return Math.max(CHIP_INCREMENT, Math.round(amount / CHIP_INCREMENT) * CHIP_INCREMENT);
}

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
    actionLog: [...state.actionLog.slice(-119), text],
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

export function createShuffledDeck(seed?: string, decks = 1): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < decks; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({
          id: d === 0 ? `${rank}-${suit}` : `${rank}-${suit}-d${d}`,
          rank,
          suit,
          faceUp: false,
        });
      }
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
  options?: {
    isDailyChallenge?: boolean;
    dailySeed?: string;
    cpuDifficulties?: CpuDifficulty[];
    isPracticeMode?: boolean;
  },
): TableState {
  const humanChips = roundToChipIncrement(Math.max(200, Math.min(bankroll, 2500)));
  const requestedDiffs =
    options?.cpuDifficulties && options.cpuDifficulties.length > 0
      ? options.cpuDifficulties.slice(0, MAX_CPU_PLAYERS)
      : DEFAULT_LOCAL_CPU_DIFFICULTIES;

  const nameCounts = new Map<string, number>();
  const cpuSeats: SeatState[] = requestedDiffs.map((diff, idx) => {
    const persona = CPU_PERSONAS.find((p) => p.difficulty === diff) ?? CPU_PERSONAS[1];
    const seen = (nameCounts.get(persona.name) ?? 0) + 1;
    nameCounts.set(persona.name, seen);
    const displayCpuName = seen > 1 ? `${persona.name} ${seen}` : persona.name;
    return {
      id: `cpu-${idx + 1}`,
      seatIndex: idx + 1,
      name: displayCpuName,
      isHuman: false,
      isCpu: true,
      difficulty: diff,
      chips: STARTING_STACK,
      cards: [],
      folded: false,
      allIn: false,
      sittingOut: false,
      satOutByGhost: false,
      currentBet: 0,
      totalContribution: 0,
      hasActedThisRound: false,
    };
  });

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
    ...cpuSeats,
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
    purchaseMarket: null,
    hereYouGo: null,
    passCards: null,
    pendingDrawSelection: [],
    turnDeadlineMs: null,
    showdown: null,
    announcements: [
      makeAnnouncement(
        "Welcome to House Rules Poker. Dealer chooses the variant for Hand #1.",
        "polite",
      ),
    ],
    actionLog: [`Table opened with ${seats.length} seats (You + ${cpuSeats.length} CPUs, $${DEFAULT_ANTE} ante).`],
    isDailyChallenge: options?.isDailyChallenge,
    dailySeed: options?.dailySeed,
    isPracticeMode: options?.isPracticeMode,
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

/**
 * Generates the CPU dealer Cross Game flip order:
 * 1st: any end (N, S, E, W).
 * 2nd: an end on the perpendicular axis (if N/S first -> E/W second; if E/W first -> N/S second).
 * 3rd & 4th: remaining two ends in random order.
 * 5th: Center card.
 */
export function generateCpuCrossFlipOrder(rng: () => number = Math.random): CrossPosition[] {
  const ends: CrossPosition[] = ["north", "south", "east", "west"];
  const first = ends[Math.floor(rng() * ends.length)];
  const isVerticalFirst = first === "north" || first === "south";
  const perpEnds: CrossPosition[] = isVerticalFirst ? ["east", "west"] : ["north", "south"];
  const second = perpEnds[Math.floor(rng() * perpEnds.length)];
  const remaining = ends.filter((e) => e !== first && e !== second);
  if (rng() < 0.5) {
    [remaining[0], remaining[1]] = [remaining[1], remaining[0]];
  }
  return [first, second, remaining[0], remaining[1], "center"];
}

export function getNextCrossFlipPosition(state: TableState): CrossPosition | null {
  const variant = getVariantById(state.variantId);
  if (variant.communityCards.layout !== "cross") return null;
  if (state.crossFlipOrder?.length) {
    for (const pos of state.crossFlipOrder) {
      const card = state.communityCards.find((c) => c.position === pos);
      if (card && !card.faceUp) return pos;
    }
    return null;
  }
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
  const activeCountEstimate = state.seats.filter((s) => !s.satOutByGhost).length;
  const neededCards = activeCountEstimate * Math.max(7, variant.privateCards.maxPrivate) + 6;
  const deckCount = Math.max(variant.deck.decks, neededCards > 52 ? 2 : 1);
  const deck = createShuffledDeck(seed, deckCount);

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
  let crossFlipOrder: CrossPosition[] | undefined;
  if (variant.communityCards.layout === "cross" && variant.communityCards.positions) {
    for (const pos of variant.communityCards.positions) {
      const c = dealFromDeck(false);
      c.position = pos;
      communityCards.push(c);
    }
    const dealerIsCpu = !state.isPracticeMode && Boolean(seats[state.dealerIndex]?.isCpu);
    if (dealerIsCpu) {
      const crossRng =
        state.isDailyChallenge && state.dailySeed
          ? mulberry32(hashSeed(`${state.dailySeed}-cross-${state.handNumber}`))
          : Math.random;
      crossFlipOrder = generateCpuCrossFlipOrder(crossRng);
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
    crossFlipOrder,
    seats,
    ghostSeat,
    phaseIndex: 0,
    currentBet: 0,
    minRaise: state.ante * 2,
    openedThisRound: false,
    cardOffer: null,
    paidExtraPrompt: null,
    flipToBeat: null,
    purchaseMarket: null,
    hereYouGo: null,
    passCards: null,
    pendingDrawSelection: [],
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
    showdown: null,
    actionLog: [],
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
export const HIGHEST_SHOWING_STARTER_VARIANTS = new Set([
  "seven-card-stud",
  "seven-card-stud-spade-split",
  "roll-your-own",
  "roll-your-own-spade-split",
  "no-peeky-rafiki",
]);

function findHighestShowingBettingSeat(state: TableState): number {
  const variant = getVariantById(state.variantId);
  const n = state.seats.length;
  let bestIdx = -1;
  let bestEval: EvaluatedHand | null = null;

  // Iterate in deal order (closest to dealer first) so ties go to the player closest to the dealer
  for (let step = 1; step <= n; step++) {
    const idx = (state.dealerIndex + step) % n;
    const seat = state.seats[idx];
    if (!seat || seat.folded || seat.sittingOut || seat.allIn || seat.chips <= 0) continue;
    const upCards = seat.cards.filter((c) => c.faceUp);
    if (upCards.length === 0) continue;
    const ev = evaluateBestHand(upCards, variant.wildCards.ranks);
    if (!bestEval || compareHands(ev, bestEval) > 0) {
      bestEval = ev;
      bestIdx = idx;
    }
  }

  if (bestIdx !== -1) return bestIdx;
  return findNextSeatIndex(
    state.seats,
    state.dealerIndex,
    (s) => !s.folded && !s.sittingOut && !s.allIn && s.chips > 0,
  );
}

function advancePhase(state: TableState): TableState {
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
    purchaseMarket: null,
    hereYouGo: null,
    passCards: null,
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

    if (step.type === "dealer-cross-flip") {
      const unflipped = current.communityCards.filter((c) => !c.faceUp && c.position);
      if (unflipped.length === 0) {
        nextIndex++;
        continue;
      }
      const chooserIndex = current.isPracticeMode ? 0 : current.dealerIndex;
      const chooser = current.seats[chooserIndex];
      const humanChooses = Boolean(current.isPracticeMode) || Boolean(chooser?.isHuman);

      if (humanChooses && chooser) {
        return pushAnnouncement(
          {
            ...current,
            currentTurnIndex: chooserIndex,
            turnDeadlineMs: Date.now() + TURN_TIMER_MS,
          },
          `${chooser.name}: Choose any face-down Cross card to flip.`,
          "polite",
        );
      }

      // CPU dealer flips automatically following the end-alternating-then-center order
      const plannedPos =
        current.crossFlipOrder?.find((p) =>
          current.communityCards.some((c) => c.position === p && !c.faceUp),
        ) ?? unflipped[0].position!;
      const communityCards = current.communityCards.map((c) =>
        c.position === plannedPos ? { ...c, faceUp: true } : c,
      );
      const flippedCard = communityCards.find((c) => c.position === plannedPos)!;
      current = pushAnnouncement(
        { ...current, communityCards },
        `${chooser?.name ?? "Dealer"} flipped ${formatCrossPositionName(plannedPos)} (${formatCardShort(flippedCard)}).`,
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
      let firstActor: number;
      if (HIGHEST_SHOWING_STARTER_VARIANTS.has(current.variantId)) {
        firstActor = findHighestShowingBettingSeat(current);
      } else if (step.betStarterShift !== undefined) {
        const shiftFrom =
          (current.dealerIndex + step.betStarterShift) % current.seats.length;
        firstActor = findNextSeatIndex(
          current.seats,
          shiftFrom,
          (s) => !s.folded && !s.sittingOut && !s.allIn && s.chips > 0,
        );
      } else {
        firstActor = findNextSeatIndex(
          current.seats,
          current.dealerIndex,
          (s) => !s.folded && !s.sittingOut && !s.allIn && s.chips > 0,
        );
      }
      return {
        ...current,
        currentTurnIndex: firstActor,
        turnDeadlineMs: Date.now() + TURN_TIMER_MS,
      };
    }

    if (step.type === "pass-cards") {
      const activeSeats = getActiveSeats(current.seats);
      if (activeSeats.length <= 1) {
        nextIndex++;
        continue;
      }
      const firstActor = findNextSeatIndex(
        current.seats,
        current.dealerIndex,
        (s) => !s.folded && !s.sittingOut,
      );
      const passCount = step.passCount ?? 1;
      const withPass: TableState = {
        ...current,
        currentTurnIndex: firstActor,
        passCards: {
          passCount,
          selections: {},
        },
        pendingDrawSelection: [],
        turnDeadlineMs: Date.now() + TURN_TIMER_MS,
      };
      return pushAnnouncement(
        withPass,
        `Pass phase: every player selects ${passCount} card${passCount > 1 ? "s" : ""} to pass right.`,
        "polite",
      );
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
      const deck = [...current.deck];
      const openingRaw = deck.pop();
      const openingCard: Card | undefined = openingRaw
        ? { ...openingRaw, faceUp: true }
        : undefined;
      const openingEval = openingCard
        ? evaluateBestHand([openingCard], variant.wildCards.ranks)
        : null;

      const withOpening: TableState = {
        ...current,
        deck,
        currentTurnIndex: firstActor,
        flipToBeat: {
          targetHand: openingEval,
          targetSeatIndex: openingCard ? -2 : null,
          openingCard,
          step: "flip",
          lastFlipperIndex: current.dealerIndex,
          actedThisCycle: [],
        },
        turnDeadlineMs: Date.now() + TURN_TIMER_MS,
      };
      if (openingCard) {
        return pushAnnouncement(
          withOpening,
          `Dealer flipped opening target card ${formatCardShort(openingCard)} — ${withOpening.seats[firstActor].name} must beat it!`,
          "polite",
        );
      }
      return withOpening;
    }

    if (step.type === "offer-up-card") {
      const maxUpCards = variant.cardOffer?.upCardsPerPlayer ?? 4;
      const needsUp = (s: SeatState) =>
        !s.folded && !s.sittingOut && s.cards.filter((c) => c.faceUp).length < maxUpCards;
      const deck = [...current.deck];
      const firstNeeding = findNextSeatIndex(current.seats, current.dealerIndex, needsUp);
      if (firstNeeding === -1) {
        nextIndex++;
        continue;
      }
      const nextCard = deck.pop();
      if (!nextCard) {
        nextIndex++;
        continue;
      }
      const offeredCard: Card = { ...nextCard, faceUp: true };
      const needingAnyCount = current.seats.filter(needsUp).length;
      const maxDeclines = variant.cardOffer?.maxDeclinesBeforeForced ?? 2;
      const mustTake = needingAnyCount <= 1;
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
          step: "offer",
          recipientSeatIndex: null,
        },
        turnDeadlineMs: Date.now() + TURN_TIMER_MS,
      };
      return pushAnnouncement(
        offeredState,
        `Dealer offers ${formatCardShort(offeredCard)} to ${current.seats[firstNeeding].name}.`,
        "polite",
      );
    }

    if (step.type === "purchase-market" && variant.purchaseMarket) {
      const deck = [...current.deck];
      const slots: PurchaseMarketSlot[] = [];
      for (const price of variant.purchaseMarket.faceUpPrices) {
        const card = deck.pop();
        if (card) {
          slots.push({
            id: `slot-${price}`,
            price,
            faceUp: true,
            card: { ...card, faceUp: true },
          });
        }
      }
      const downCard = deck.pop();
      if (downCard) {
        slots.push({
          id: `slot-${variant.purchaseMarket.faceDownPrice}`,
          price: variant.purchaseMarket.faceDownPrice,
          faceUp: false,
          card: { ...downCard, faceUp: false },
        });
      }
      const targetCards = variant.purchaseMarket.targetCards;
      const firstBuyer = findNextSeatIndex(
        current.seats,
        current.dealerIndex,
        (s) => !s.folded && !s.sittingOut && s.cards.length < targetCards,
      );
      if (firstBuyer === -1 || slots.length === 0) {
        nextIndex++;
        continue;
      }
      const marketSummary = slots
        .map((sl) => (sl.faceUp ? `$${sl.price} (${formatCardShort(sl.card)})` : `$${sl.price} (Face Down)`))
        .join(", ");
      return pushAnnouncement(
        {
          ...current,
          deck,
          currentTurnIndex: firstBuyer,
          purchaseMarket: { slots, targetCards },
          turnDeadlineMs: Date.now() + TURN_TIMER_MS,
        },
        `Card Market open: ${marketSummary}. ${current.seats[firstBuyer].name} buys first.`,
        "polite",
      );
    }

    if (step.type === "here-you-go" && variant.hereYouGo) {
      return setupNextHereYouGoPick(current, current.dealerIndex, variant.hereYouGo.targetCards);
    }

    if (step.type === "choose-line") {
      // Pre-select the stronger Cross line for every active player; pause for human confirmation
      const seats = current.seats.map((seat) => {
        if (seat.folded || seat.sittingOut) return seat;
        const evals = evaluateCrossLines(seat.cards, current.communityCards, variant.wildCards.ranks);
        return { ...seat, chosenLine: evals.bestLine, hasActedThisRound: !seat.isHuman };
      });
      const nextHuman = seats.find((s) => s.isHuman && !s.folded && !s.sittingOut);
      if (nextHuman) {
        return pushAnnouncement(
          {
            ...current,
            seats,
            currentTurnIndex: nextHuman.seatIndex,
            turnDeadlineMs: Date.now() + TURN_TIMER_MS,
          },
          "Choose your Cross Game line (Vertical or Horizontal) before the final betting round.",
          "assertive",
        );
      }
      current = { ...current, seats };
      nextIndex++;
      continue;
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
    const minTarget = Math.min(
      maxTotalBet,
      roundToChipIncrement(next.currentBet + Math.max(CHIP_INCREMENT, next.minRaise)),
    );
    const snappedRequested =
      action.type === "all-in"
        ? maxTotalBet
        : Math.min(maxTotalBet, Math.max(minTarget, roundToChipIncrement(action.amount)));
    const targetBet = snappedRequested;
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
    if (next.flipToBeat?.step === "betting") {
      return advanceFlipToBeatAfterBetting(next);
    }
    if (next.cardOffer?.step === "mini-betting") {
      return continueCardOfferAfterBet(
        {
          ...next,
          currentBet: 0,
          minRaise: next.ante * 2,
          openedThisRound: false,
          seats: next.seats.map((s) => ({ ...s, currentBet: 0, hasActedThisRound: false })),
        },
        next.cardOffer.recipientSeatIndex ?? seatIndex,
      );
    }
    if (next.hereYouGo?.step === "mini-betting") {
      return setupNextHereYouGoPick(
        {
          ...next,
          currentBet: 0,
          minRaise: next.ante * 2,
          openedThisRound: false,
          seats: next.seats.map((s) => ({ ...s, currentBet: 0, hasActedThisRound: false })),
        },
        next.hereYouGo.pickerSeatIndex,
        next.hereYouGo.targetCards,
      );
    }
    const endPhase = getCurrentPhase(next);
    if (endPhase?.type === "bet" && endPhase.minHandToOpen && !next.openedThisRound) {
      return resolveNoPairQualifier(next);
    }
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
    if (next.flipToBeat?.step === "betting") {
      return advanceFlipToBeatAfterBetting(next);
    }
    if (next.cardOffer?.step === "mini-betting") {
      return continueCardOfferAfterBet(
        {
          ...next,
          currentBet: 0,
          minRaise: next.ante * 2,
          openedThisRound: false,
          seats: next.seats.map((s) => ({ ...s, currentBet: 0, hasActedThisRound: false })),
        },
        next.cardOffer.recipientSeatIndex ?? seatIndex,
      );
    }
    if (next.hereYouGo?.step === "mini-betting") {
      return setupNextHereYouGoPick(
        {
          ...next,
          currentBet: 0,
          minRaise: next.ante * 2,
          openedThisRound: false,
          seats: next.seats.map((s) => ({ ...s, currentBet: 0, hasActedThisRound: false })),
        },
        next.hereYouGo.pickerSeatIndex,
        next.hereYouGo.targetCards,
      );
    }
    const endPhase = getCurrentPhase(next);
    if (endPhase?.type === "bet" && endPhase.minHandToOpen && !next.openedThisRound) {
      return resolveNoPairQualifier(next);
    }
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
  const phase = getCurrentPhase(state);
  const maxDiscard = phase?.maxDiscard ?? 3;
  const cappedIds = discardCardIds.slice(0, maxDiscard);
  const deck = [...state.deck];
  const seats = state.seats.map((s) => ({ ...s, cards: [...s.cards] }));
  const actor = seats[seatIndex];
  const discardSet = new Set(cappedIds);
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
 * Pass 3-2-1 / Pass 1-2-3: player locks in `passCount` cards to pass simultaneously to the player on their right.
 */
export function applyPassCardsAction(
  state: TableState,
  seatIndex: number,
  cardIds: string[],
): TableState {
  if (state.stage !== "playing" || state.currentTurnIndex !== seatIndex) return state;
  const pc = state.passCards;
  if (!pc) return state;
  const actor = state.seats[seatIndex];
  if (!actor || actor.folded || actor.sittingOut) return state;

  const validIds = Array.from(new Set(cardIds)).filter((id) =>
    actor.cards.some((c) => c.id === id),
  );
  if (validIds.length !== pc.passCount) return state;

  const nextSelections: Record<string, string[]> = {
    ...pc.selections,
    [actor.id]: validIds,
  };

  const seats = state.seats.map((s) =>
    s.seatIndex === seatIndex
      ? { ...s, hasActedThisRound: true, lastAction: `Passing ${pc.passCount}` }
      : { ...s },
  );

  const nextActor = findNextSeatIndex(
    seats,
    seatIndex,
    (s) => !s.folded && !s.sittingOut && !nextSelections[s.id],
  );

  if (nextActor !== -1) {
    return {
      ...state,
      seats,
      passCards: {
        ...pc,
        selections: nextSelections,
      },
      pendingDrawSelection: [],
      currentTurnIndex: nextActor,
      turnDeadlineMs: Date.now() + TURN_TIMER_MS,
    };
  }

  // Everyone has chosen — execute simultaneous pass to the right (next active seat in deal order)!
  const n = seats.length;
  const activeOrder: number[] = [];
  for (let step = 1; step <= n; step++) {
    const idx = (state.dealerIndex + step) % n;
    if (!seats[idx].folded && !seats[idx].sittingOut) {
      activeOrder.push(idx);
    }
  }

  const outgoingByPos = new Map<number, Card[]>();
  const keptBySeatIdx = new Map<number, Card[]>();

  for (let pos = 0; pos < activeOrder.length; pos++) {
    const sIdx = activeOrder[pos];
    const seat = seats[sIdx];
    const chosenSet = new Set(nextSelections[seat.id] ?? []);
    const outgoing = seat.cards
      .filter((c) => chosenSet.has(c.id))
      .map((c) => ({ ...c, faceUp: false }));
    const kept = seat.cards.filter((c) => !chosenSet.has(c.id));
    outgoingByPos.set(pos, outgoing);
    keptBySeatIdx.set(sIdx, kept);
  }

  const updatedSeats = seats.map((s) => ({ ...s, cards: [...s.cards] }));
  for (let pos = 0; pos < activeOrder.length; pos++) {
    const receiverIdx = activeOrder[(pos + 1) % activeOrder.length];
    const incoming = outgoingByPos.get(pos) ?? [];
    const kept = keptBySeatIdx.get(receiverIdx) ?? updatedSeats[receiverIdx].cards;
    updatedSeats[receiverIdx] = {
      ...updatedSeats[receiverIdx],
      cards: [...kept, ...incoming],
      lastAction: `Passed ${pc.passCount} right`,
    };
  }

  const passedState = pushAnnouncement(
    {
      ...state,
      seats: updatedSeats,
      passCards: null,
      pendingDrawSelection: [],
    },
    `Everyone passed ${pc.passCount} card${pc.passCount > 1 ? "s" : ""} to the player on their right!`,
    "polite",
  );

  return advancePhase(passedState);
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
  if (
    state.stage !== "playing" ||
    state.currentTurnIndex !== seatIndex ||
    state.paidExtraPrompt ||
    state.flipToBeat?.step === "betting"
  ) {
    return state;
  }
  const variant = getVariantById(state.variantId);
  const seats = state.seats.map((s) => ({ ...s, cards: s.cards.map((c) => ({ ...c })) }));
  const actor = seats[seatIndex];
  const downCards = actor.cards.filter((c) => !c.faceUp);
  if (downCards.length === 0) {
    return advanceFlipToBeatAfterBetting({
      ...state,
      flipToBeat: {
        targetHand: state.flipToBeat?.targetHand ?? null,
        targetSeatIndex: state.flipToBeat?.targetSeatIndex ?? null,
        step: "flip",
        lastFlipperIndex: seatIndex,
        actedThisCycle: state.flipToBeat?.actedThisCycle ?? [],
      },
    });
  }

  const chosen =
    (cardId ? downCards.find((c) => c.id === cardId) : undefined) ?? downCards[0];
  chosen.faceUp = true;
  chosen.noPeek = false;
  actor.lastAction = `Flipped ${formatCardShort(chosen)}`;

  const visibleCards = actor.cards.filter((c) => c.faceUp);
  const visibleEval = evaluateBestHand(visibleCards, variant.wildCards.ranks);
  const ftb: NonNullable<TableState["flipToBeat"]> = state.flipToBeat ?? {
    targetHand: null,
    targetSeatIndex: null,
    step: "flip",
    lastFlipperIndex: state.dealerIndex,
    actedThisCycle: [],
  };

  let next: TableState = { ...state, seats };
  next = pushAnnouncement(
    next,
    `${actor.name} flipped ${formatCardShort(chosen)} (${visibleEval.description}).`,
    "polite",
  );

  // Check paid extra action if configured on variant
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
  const ftb: NonNullable<TableState["flipToBeat"]> = next.flipToBeat ?? {
    targetHand: null,
    targetSeatIndex: null,
    step: "flip",
    lastFlipperIndex: next.dealerIndex,
    actedThisCycle: [],
  };

  return continueAfterFlip(next, seatIndex, visibleEval, ftb);
}

/**
 * Finds the highest visible active player who is eligible to bet (used when bet reverts to highest hand).
 */
function findHighestVisibleBettingSeat(state: TableState, preferredSeatIndex: number | null): number {
  const isBettable = (s: SeatState | undefined) =>
    Boolean(s && !s.folded && !s.sittingOut && !s.allIn && s.chips > 0);

  if (preferredSeatIndex !== null && preferredSeatIndex >= 0 && isBettable(state.seats[preferredSeatIndex])) {
    return preferredSeatIndex;
  }

  const variant = getVariantById(state.variantId);
  const candidates = state.seats.filter((s) => isBettable(s));
  if (candidates.length === 0) return -1;

  let bestSeat = candidates[0];
  let bestEval: EvaluatedHand | null = null;
  for (const s of candidates) {
    const vis = s.cards.filter((c) => c.faceUp);
    if (vis.length === 0) continue;
    const ev = evaluateBestHand(vis, variant.wildCards.ranks);
    if (!bestEval || compareHands(ev, bestEval) > 0) {
      bestEval = ev;
      bestSeat = s;
    }
  }
  return bestSeat.seatIndex;
}

/**
 * Builds the exact Nighttime Baseball flip rotation:
 * Player 1 (left of dealer), Player 2, ..., Dealer, then Ghost (-1) if enabled, then back to Player 1.
 */
function getFlipRotationOrder(state: TableState): number[] {
  const n = state.seats.length;
  const order: number[] = [];
  for (let step = 1; step <= n; step++) {
    order.push((state.dealerIndex + step) % n);
  }
  if (state.ghostSeat?.enabled) {
    order.push(-1);
  }
  return order;
}

function startFlipToBeatBetting(
  state: TableState,
  lastFlipperIndex: number,
  betStarterIndex: number,
  targetHand: EvaluatedHand | null,
  targetSeatIndex: number | null,
  reason: string,
): TableState {
  const resetSeats = state.seats.map((s) => ({
    ...s,
    currentBet: 0,
    hasActedThisRound: false,
  }));

  const baseState: TableState = {
    ...state,
    seats: resetSeats,
    currentBet: 0,
    minRaise: state.ante * 2,
    openedThisRound: false,
    flipToBeat: {
      targetHand,
      targetSeatIndex,
      openingCard: state.flipToBeat?.openingCard,
      step: "betting",
      lastFlipperIndex,
      betTriggerReason: reason,
      actedThisCycle: state.flipToBeat?.actedThisCycle ?? [],
    },
  };

  const eligible = getBettingEligibleSeats(resetSeats);
  if (eligible.length <= 1) {
    return advanceFlipToBeatAfterBetting(pushAnnouncement(baseState, reason, "polite"));
  }

  const starter =
    betStarterIndex >= 0 &&
    !resetSeats[betStarterIndex]?.folded &&
    !resetSeats[betStarterIndex]?.sittingOut &&
    !resetSeats[betStarterIndex]?.allIn &&
    (resetSeats[betStarterIndex]?.chips ?? 0) > 0
      ? betStarterIndex
      : findHighestVisibleBettingSeat(baseState, targetSeatIndex);

  if (starter === -1) {
    return advanceFlipToBeatAfterBetting(baseState);
  }

  return pushAnnouncement(
    {
      ...baseState,
      currentTurnIndex: starter,
      turnDeadlineMs: Date.now() + TURN_TIMER_MS,
    },
    reason,
    "polite",
  );
}

function continueAfterFlip(
  state: TableState,
  seatIndex: number,
  visibleEval: EvaluatedHand,
  ftb: NonNullable<TableState["flipToBeat"]>,
): TableState {
  const actor = state.seats[seatIndex];
  const remainingDown = actor.cards.filter((c) => !c.faceUp).length;

  // First player sets the leading visible hand with 1 flip -> betting round starts with them
  if (!ftb.targetHand) {
    return startFlipToBeatBetting(
      state,
      seatIndex,
      seatIndex,
      visibleEval,
      seatIndex,
      `${actor.name} set the leading hand (${visibleEval.description}) — betting round!`,
    );
  }

  // Subsequent player beat the previous highest visible hand -> betting round starts with them!
  if (compareHands(visibleEval, ftb.targetHand) > 0) {
    return startFlipToBeatBetting(
      state,
      seatIndex,
      seatIndex,
      visibleEval,
      seatIndex,
      `${actor.name} beat the previous hand with ${visibleEval.description} — betting round!`,
    );
  }

  // Subsequent player ran out of cards without beating the leading hand -> AUTO-FOLD!
  if (remainingDown === 0) {
    const variant = getVariantById(state.variantId);
    const seats = state.seats.map((s) =>
      s.seatIndex === seatIndex
        ? { ...s, folded: true, lastAction: "Auto-Fold (Couldn't Beat)" }
        : { ...s },
    );
    const foldedState = pushAnnouncement(
      {
        ...state,
        seats,
        flipToBeat: {
          ...ftb,
          lastFlipperIndex: seatIndex,
        },
      },
      `${actor.name} flipped all cards, could not beat the leading hand, and automatically folded!`,
      "assertive",
    );

    const activeAfter = getActiveSeats(foldedState.seats);
    if (activeAfter.length === 0 || (activeAfter.length <= 1 && !variant.ghostSeat?.enabled)) {
      return resolveShowdown(foldedState);
    }

    // If they couldn't beat the dealer's opening card (-2), move straight to the next flipper
    if (ftb.targetSeatIndex === -2) {
      return advanceFlipToBeatAfterBetting(foldedState);
    }

    const revertStarter = findHighestVisibleBettingSeat(foldedState, ftb.targetSeatIndex);
    const leaderName =
      ftb.targetSeatIndex === -1
        ? "Ghost Seat (highest active player bets)"
        : ftb.targetSeatIndex !== null && foldedState.seats[ftb.targetSeatIndex]
          ? foldedState.seats[ftb.targetSeatIndex].name
          : "highest hand";
    return startFlipToBeatBetting(
      foldedState,
      seatIndex,
      revertStarter,
      ftb.targetHand,
      ftb.targetSeatIndex,
      `Bet reverts to ${leaderName}!`,
    );
  }

  // Still needs to flip again to beat the leading hand
  return {
    ...state,
    flipToBeat: {
      ...ftb,
      step: "flip",
    },
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };
}

function runGhostFlipTurn(state: TableState): TableState {
  if (!state.ghostSeat?.enabled || !state.flipToBeat) {
    return resolveShowdown(state);
  }
  const variant = getVariantById(state.variantId);
  const ghostCards = state.ghostSeat.cards.map((c) => ({ ...c }));
  const flippedNow: string[] = [];
  let ghostEval: EvaluatedHand | null = null;
  let beatTarget = false;

  for (const card of ghostCards) {
    if (card.faceUp) continue;
    card.faceUp = true;
    card.noPeek = false;
    flippedNow.push(formatCardShort(card));
    const vis = ghostCards.filter((c) => c.faceUp);
    ghostEval = evaluateBestHand(vis, variant.wildCards.ranks);
    if (!state.flipToBeat.targetHand || compareHands(ghostEval, state.flipToBeat.targetHand) > 0) {
      beatTarget = true;
      break;
    }
  }

  const nextState: TableState = {
    ...state,
    ghostSeat: {
      ...state.ghostSeat,
      cards: ghostCards,
    },
  };

  if (flippedNow.length === 0) {
    return advanceFlipToBeatAfterBetting({
      ...nextState,
      flipToBeat: {
        ...state.flipToBeat,
        lastFlipperIndex: -1,
      },
    });
  }

  if (beatTarget && ghostEval) {
    const betStarter = findHighestVisibleBettingSeat(nextState, null);
    return startFlipToBeatBetting(
      nextState,
      -1,
      betStarter,
      ghostEval,
      -1,
      `Ghost Seat flipped ${flippedNow.join(", ")} (${ghostEval.description}) and beat the table — betting round!`,
    );
  }

  // Ghost could not beat player A: auto-fold all other players (B, C, etc.) who have all cards turned up and cannot beat player A!
  let afterGhostState = nextState;
  const targetHand = state.flipToBeat.targetHand;
  const targetIdx = state.flipToBeat.targetSeatIndex;
  if (targetHand && targetIdx !== null && targetIdx >= 0) {
    const autoFoldedNames: string[] = [];
    const updatedSeats = nextState.seats.map((s) => {
      if (s.seatIndex === targetIdx || s.folded || s.sittingOut) return s;
      const allFaceUp = s.cards.length > 0 && s.cards.every((c) => c.faceUp);
      if (!allFaceUp) return s;
      const ev = evaluateBestHand(s.cards, variant.wildCards.ranks);
      if (compareHands(ev, targetHand) <= 0) {
        autoFoldedNames.push(s.name);
        return { ...s, folded: true, lastAction: "Auto-Fold (Couldn't Beat)" };
      }
      return s;
    });
    if (autoFoldedNames.length > 0) {
      afterGhostState = pushAnnouncement(
        { ...nextState, seats: updatedSeats },
        `${autoFoldedNames.join(", ")} had all cards face up, could not beat ${nextState.seats[targetIdx]?.name ?? "the leader"}, and automatically folded!`,
        "assertive",
      );
    }
  }

  const activeAfterGhost = getActiveSeats(afterGhostState.seats);
  const leaderSeat =
    targetIdx !== null && targetIdx >= 0 ? afterGhostState.seats[targetIdx] : null;
  if (activeAfterGhost.length <= 1) {
    return resolveShowdown(
      pushAnnouncement(
        afterGhostState,
        `Ghost Seat flipped ${flippedNow.join(", ")} and could not beat ${leaderSeat?.name ?? "the lead"}!`,
        "polite",
      ),
    );
  }

  const revertStarter = findHighestVisibleBettingSeat(afterGhostState, targetIdx);
  const leaderName = leaderSeat ? leaderSeat.name : "highest hand";
  return startFlipToBeatBetting(
    afterGhostState,
    -1,
    revertStarter,
    targetHand,
    targetIdx,
    `Ghost Seat flipped ${flippedNow.join(", ")} and could not beat the lead — bet reverts to ${leaderName}!`,
  );
}

function advanceFlipToBeatAfterBetting(state: TableState): TableState {
  const variant = getVariantById(state.variantId);
  const active = getActiveSeats(state.seats);
  if (active.length === 0 || (active.length <= 1 && !variant.ghostSeat?.enabled)) {
    return resolveShowdown(state);
  }

  const ftb = state.flipToBeat;
  if (!ftb) return resolveShowdown(state);

  const resetState: TableState = {
    ...state,
    currentBet: 0,
    minRaise: state.ante * 2,
    openedThisRound: false,
    seats: state.seats.map((s) => ({ ...s, currentBet: 0, hasActedThisRound: false })),
  };

  // If the current leader folded during the betting round, recompute the highest visible remaining hand
  let targetHand = ftb.targetHand;
  let targetSeatIndex = ftb.targetSeatIndex;
  if (
    targetSeatIndex !== null &&
    targetSeatIndex >= 0 &&
    (resetState.seats[targetSeatIndex]?.folded || resetState.seats[targetSeatIndex]?.sittingOut)
  ) {
    targetHand = null;
    targetSeatIndex = null;
    for (const s of active) {
      const vis = s.cards.filter((c) => c.faceUp);
      if (vis.length === 0) continue;
      const ev = evaluateBestHand(vis, variant.wildCards.ranks);
      if (!targetHand || compareHands(ev, targetHand) > 0) {
        targetHand = ev;
        targetSeatIndex = s.seatIndex;
      }
    }
    if (resetState.ghostSeat?.enabled) {
      const gVis = resetState.ghostSeat.cards.filter((c) => c.faceUp);
      if (gVis.length > 0) {
        const gEv = evaluateBestHand(gVis, variant.wildCards.ranks);
        if (!targetHand || compareHands(gEv, targetHand) > 0) {
          targetHand = gEv;
          targetSeatIndex = -1;
        }
      }
    }
  }

  const order = getFlipRotationOrder(resetState);
  const lastPos = order.indexOf(ftb.lastFlipperIndex);
  const startPos = lastPos >= 0 ? lastPos : order.length - 1;

  // Find the next participant in rotation (Player 1, 2, ..., Dealer, Ghost, back to Player 1)
  // who is NOT already the current leading hand and still has face-down cards to flip.
  for (let step = 1; step <= order.length; step++) {
    const candidate = order[(startPos + step) % order.length];
    if (candidate === targetSeatIndex) continue;
    if (candidate === -1) {
      if (resetState.ghostSeat?.enabled && resetState.ghostSeat.cards.some((c) => !c.faceUp)) {
        return runGhostFlipTurn({
          ...resetState,
          flipToBeat: {
            ...ftb,
            targetHand,
            targetSeatIndex,
            step: "flip",
          },
        });
      }
    } else {
      const seat = resetState.seats[candidate];
      if (seat && !seat.folded && !seat.sittingOut && seat.cards.some((c) => !c.faceUp)) {
        return {
          ...resetState,
          currentTurnIndex: candidate,
          flipToBeat: {
            ...ftb,
            targetHand,
            targetSeatIndex,
            step: "flip",
          },
          turnDeadlineMs: Date.now() + TURN_TIMER_MS,
        };
      }
    }
  }

  // Nobody else has unflipped cards left to challenge the leader -> Showdown!
  return resolveShowdown(resetState);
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
  if (!offer || offer.step !== "offer" || offer.offeredToSeatIndex !== seatIndex) return state;

  const variant = getVariantById(state.variantId);
  const maxUpCards = variant.cardOffer?.upCardsPerPlayer ?? 4;
  const needsUp = (s: SeatState) =>
    !s.folded && !s.sittingOut && s.cards.filter((c) => c.faceUp).length < maxUpCards;

  const actualDecision = offer.mustTake ? "take" : decision;
  const seats = state.seats.map((s) => ({ ...s, cards: [...s.cards] }));
  const actor = seats[seatIndex];

  // Safety guard: once a player has 4 face-up cards, never offer or deal them another up-card
  if (actor.cards.filter((c) => c.faceUp).length >= maxUpCards) {
    return continueCardOfferAfterBet(state, seatIndex);
  }

  if (actualDecision === "take") {
    actor.cards.push({ ...offer.card, faceUp: true });
    actor.lastAction = `Took ${formatCardShort(offer.card)}`;
    const received = offer.receivedThisRound.includes(actor.id)
      ? offer.receivedThisRound
      : [...offer.receivedThisRound, actor.id];

    const updatedState: TableState = {
      ...state,
      seats,
      cardOffer: {
        ...offer,
        receivedThisRound: received,
        recipientSeatIndex: seatIndex,
      },
    };

    // Voluntary bet occurs immediately after a player receives a card!
    const eligible = getBettingEligibleSeats(seats);
    if (!actor.allIn && actor.chips > 0 && eligible.length > 1) {
      return pushAnnouncement(
        {
          ...updatedState,
          currentTurnIndex: seatIndex,
          cardOffer: {
            ...offer,
            receivedThisRound: received,
            step: "recipient-bet",
            recipientSeatIndex: seatIndex,
          },
          turnDeadlineMs: Date.now() + TURN_TIMER_MS,
        },
        `${actor.name} took ${formatCardShort(offer.card)} face up — voluntary bet or no bet?`,
        "polite",
      );
    }

    return continueCardOfferAfterBet(
      pushAnnouncement(
        updatedState,
        `${actor.name} took ${formatCardShort(offer.card)} face up.`,
        "polite",
      ),
      seatIndex,
    );
  }

  // Declined: pass same card to next player who still has fewer than 4 face-up cards
  actor.lastAction = `Declined ${formatCardShort(offer.card)}`;
  const nextDeclines = offer.declines + 1;
  const needingAnyCount = seats.filter(needsUp).length;
  const otherNeedingRoundIdx = findNextSeatIndex(
    seats,
    seatIndex,
    (s) => s.seatIndex !== seatIndex && needsUp(s) && !offer.receivedThisRound.includes(s.id),
  );
  const nextOfferIdx =
    otherNeedingRoundIdx !== -1
      ? otherNeedingRoundIdx
      : findNextSeatIndex(seats, seatIndex, (s) => s.seatIndex !== seatIndex && needsUp(s));
  const resolvedNextIdx = nextOfferIdx !== -1 ? nextOfferIdx : seatIndex;

  const mustTake = nextDeclines >= offer.maxDeclines || needingAnyCount <= 1;

  let next: TableState = {
    ...state,
    seats,
    currentTurnIndex: resolvedNextIdx,
    cardOffer: {
      ...offer,
      offeredToSeatIndex: resolvedNextIdx,
      declines: nextDeclines,
      mustTake,
      step: "offer",
    },
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };

  next = pushAnnouncement(
    next,
    `${actor.name} declined ${formatCardShort(offer.card)} (${nextDeclines}/${offer.maxDeclines} declines). Passed to ${seats[resolvedNextIdx].name}${mustTake ? " — must take!" : "."}`,
    mustTake ? "assertive" : "polite",
  );

  return next;
}

/**
 * Do You Want This Card?: Voluntary bet decision immediately after receiving a card.
 */
export function applyCardOfferRecipientBet(
  state: TableState,
  seatIndex: number,
  action: { type: "pass" } | { type: "bet"; amount: number } | { type: "all-in" },
): TableState {
  const offer = state.cardOffer;
  if (
    state.stage !== "playing" ||
    !offer ||
    offer.step !== "recipient-bet" ||
    state.currentTurnIndex !== seatIndex
  ) {
    return state;
  }

  if (action.type === "pass") {
    const seats = state.seats.map((s) =>
      s.seatIndex === seatIndex ? { ...s, lastAction: "No Bet" } : s,
    );
    const next = pushAnnouncement(
      { ...state, seats },
      `${seats[seatIndex].name} chose not to bet.`,
      "polite",
    );
    return continueCardOfferAfterBet(next, seatIndex);
  }

  // Recipient places a voluntary bet -> run a mini-betting round around the table
  const seats = state.seats.map((s) => ({
    ...s,
    currentBet: 0,
    hasActedThisRound: false,
  }));
  const actor = seats[seatIndex];
  const minBet = Math.min(actor.chips, state.ante * 2);
  const requested =
    action.type === "all-in"
      ? actor.chips
      : Math.min(actor.chips, Math.max(minBet, roundToChipIncrement(action.amount)));
  actor.chips -= requested;
  actor.currentBet = requested;
  actor.totalContribution += requested;
  actor.hasActedThisRound = true;
  if (actor.chips === 0) {
    actor.allIn = true;
    actor.lastAction = `All-In ($${requested})`;
  } else {
    actor.lastAction = `Bet $${requested}`;
  }

  const newPot = state.pot + requested;
  const sidePots = computeSidePots(seats, newPot);

  const nextActor = findNextSeatIndex(
    seats,
    seatIndex,
    (s) => !s.folded && !s.sittingOut && !s.allIn && s.chips > 0 && !s.hasActedThisRound,
  );

  let next: TableState = {
    ...state,
    seats,
    pot: newPot,
    sidePots,
    currentBet: requested,
    minRaise: Math.max(state.ante * 2, requested),
    openedThisRound: true,
    cardOffer: {
      ...offer,
      step: "mini-betting",
    },
  };

  next = pushAnnouncement(
    next,
    actor.allIn
      ? `${actor.name} pushed ALL-IN for $${requested} after receiving a card!`
      : `${actor.name} voluntarily bet $${requested} after receiving a card!`,
    actor.allIn ? "assertive" : "polite",
  );

  if (nextActor === -1) {
    return continueCardOfferAfterBet(
      {
        ...next,
        currentBet: 0,
        minRaise: next.ante * 2,
        openedThisRound: false,
        seats: next.seats.map((s) => ({ ...s, currentBet: 0, hasActedThisRound: false })),
      },
      seatIndex,
    );
  }

  return {
    ...next,
    currentTurnIndex: nextActor,
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };
}

function continueCardOfferAfterBet(state: TableState, fromSeatIndex: number): TableState {
  const offer = state.cardOffer;
  if (!offer) return advancePhase(state);

  const active = getActiveSeats(state.seats);
  if (active.length <= 1) {
    return resolveShowdown({ ...state, cardOffer: null });
  }

  const variant = getVariantById(state.variantId);
  const maxUpCards = variant.cardOffer?.upCardsPerPlayer ?? 4;
  const needsUp = (s: SeatState) =>
    !s.folded && !s.sittingOut && s.cards.filter((c) => c.faceUp).length < maxUpCards;

  const needingThisRound = state.seats.filter(
    (s) => needsUp(s) && !offer.receivedThisRound.includes(s.id),
  );
  if (needingThisRound.length === 0) {
    return advancePhase({ ...state, cardOffer: null });
  }

  const nextNeedingIdx = findNextSeatIndex(
    state.seats,
    fromSeatIndex,
    (s) => needsUp(s) && !offer.receivedThisRound.includes(s.id),
  );
  const deck = [...state.deck];
  const nextCard = deck.pop();
  if (!nextCard || nextNeedingIdx === -1) {
    return advancePhase({ ...state, cardOffer: null });
  }
  const offeredCard: Card = { ...nextCard, faceUp: true };
  const needingAnyCount = state.seats.filter(needsUp).length;
  const mustTake = needingAnyCount <= 1;

  const next: TableState = {
    ...state,
    deck,
    currentTurnIndex: nextNeedingIdx,
    cardOffer: {
      card: offeredCard,
      offeredToSeatIndex: nextNeedingIdx,
      declines: 0,
      maxDeclines: offer.maxDeclines,
      mustTake,
      receivedThisRound: offer.receivedThisRound,
      roundIndex: offer.roundIndex,
      step: "offer",
      recipientSeatIndex: null,
    },
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };

  return pushAnnouncement(
    next,
    `Dealer offers ${formatCardShort(offeredCard)} to ${next.seats[nextNeedingIdx].name}.`,
    "polite",
  );
}

/**
 * Cross Game: dealer chooses which face-down Cross card (N, S, E, W, or Center) to flip.
 */
export function applyDealerCrossFlip(
  state: TableState,
  seatIndex: number,
  position: CrossPosition,
): TableState {
  if (state.stage !== "playing" || state.currentTurnIndex !== seatIndex) return state;
  const phase = getCurrentPhase(state);
  if (!phase || phase.type !== "dealer-cross-flip") return state;
  const target = state.communityCards.find((c) => c.position === position && !c.faceUp);
  if (!target) return state;

  const communityCards = state.communityCards.map((c) =>
    c.position === position ? { ...c, faceUp: true } : c,
  );
  const flipped = communityCards.find((c) => c.position === position)!;
  const actor = state.seats[seatIndex];
  const next = pushAnnouncement(
    { ...state, communityCards },
    `${actor?.name ?? "Dealer"} flipped ${formatCrossPositionName(position)} (${formatCardShort(flipped)}).`,
    "polite",
  );
  return advancePhase(next);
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
    s.seatIndex === seatIndex ? { ...s, chosenLine: line, hasActedThisRound: true } : s,
  );
  const actor = seats[seatIndex];
  const nextState = pushAnnouncement(
    { ...state, seats },
    `${actor?.name ?? "Player"} locked in the ${line === "vertical" ? "Vertical" : "Horizontal"} line.`,
    "polite",
  );
  const nextHuman = seats.find(
    (s) => s.isHuman && !s.folded && !s.sittingOut && !s.hasActedThisRound,
  );
  if (nextHuman) {
    return {
      ...nextState,
      currentTurnIndex: nextHuman.seatIndex,
      turnDeadlineMs: Date.now() + TURN_TIMER_MS,
    };
  }
  return advancePhase(nextState);
}

/**
 * The Purchase Game & The Purchase Game Extended:
 * Buy a card from the sliding market ($5 / $10 [/$15] face-up, or $25 face-down).
 * Face-up purchases stay face up; $25 face-down purchases stay hidden from opponents.
 * When a face-up slot is bought, higher face-up slots slide down and a new card flips into the top face-up slot.
 */
export function applyPurchaseCardAction(
  state: TableState,
  seatIndex: number,
  slotId: string,
): TableState {
  if (state.stage !== "playing" || state.currentTurnIndex !== seatIndex || !state.purchaseMarket) {
    return state;
  }
  const market = state.purchaseMarket;
  const slotIdx = market.slots.findIndex((sl) => sl.id === slotId);
  if (slotIdx === -1) return state;

  const deck = [...state.deck];
  const seats = state.seats.map((s) => ({ ...s, cards: [...s.cards] }));
  const actor = seats[seatIndex];
  if (!actor || actor.folded || actor.sittingOut || actor.cards.length >= market.targetCards) {
    return state;
  }

  const chosenSlot = market.slots[slotIdx];
  const paid = Math.min(actor.chips, chosenSlot.price);
  actor.chips -= paid;
  actor.totalContribution += paid;
  if (actor.chips === 0) actor.allIn = true;

  const purchasedCard: Card = { ...chosenSlot.card, faceUp: chosenSlot.faceUp };
  actor.cards.push(purchasedCard);
  actor.lastAction = chosenSlot.faceUp
    ? `Bought ${formatCardShort(purchasedCard)} ($${paid})`
    : `Bought blind card ($${paid})`;

  // Slide face-up market slots or refill face-down slot
  const nextSlots: PurchaseMarketSlot[] = market.slots.map((sl) => ({ ...sl }));
  if (chosenSlot.faceUp) {
    const faceUpIndices = nextSlots
      .map((sl, i) => (sl.faceUp ? i : -1))
      .filter((i) => i >= 0);
    const posInFaceUp = faceUpIndices.indexOf(slotIdx);
    for (let k = posInFaceUp; k < faceUpIndices.length - 1; k++) {
      const targetIdx = faceUpIndices[k];
      const sourceIdx = faceUpIndices[k + 1];
      nextSlots[targetIdx] = {
        ...nextSlots[targetIdx],
        card: { ...nextSlots[sourceIdx].card, faceUp: true },
      };
    }
    const topFaceUpIdx = faceUpIndices[faceUpIndices.length - 1];
    const fresh = deck.pop();
    if (fresh) {
      nextSlots[topFaceUpIdx] = {
        ...nextSlots[topFaceUpIdx],
        card: { ...fresh, faceUp: true },
      };
    }
  } else {
    const fresh = deck.pop();
    if (fresh) {
      nextSlots[slotIdx] = {
        ...nextSlots[slotIdx],
        card: { ...fresh, faceUp: false },
      };
    }
  }

  const newPot = state.pot + paid;
  const computedPots = computeSidePots(seats, newPot);

  let next: TableState = {
    ...state,
    deck,
    seats,
    pot: newPot,
    sidePots: computedPots,
    purchaseMarket: { ...market, slots: nextSlots },
  };

  next = pushAnnouncement(
    next,
    chosenSlot.faceUp
      ? `${actor.name} bought ${formatCardShort(purchasedCard)} face up for $${paid} (${actor.cards.length}/${market.targetCards}).`
      : `${actor.name} bought the $${paid} face-down card (${actor.cards.length}/${market.targetCards}).`,
    "polite",
  );

  const nextBuyer = findNextSeatIndex(
    seats,
    seatIndex,
    (s) => !s.folded && !s.sittingOut && s.cards.length < market.targetCards,
  );
  if (nextBuyer === -1) {
    next = pushAnnouncement(
      next,
      `All players now hold ${market.targetCards} cards — moving to Final Betting!`,
      "assertive",
    );
    return advancePhase(next);
  }

  return {
    ...next,
    currentTurnIndex: nextBuyer,
    turnDeadlineMs: Date.now() + TURN_TIMER_MS,
  };
}

/**
 * Internal helper: prepares the next private card pick in Here You Go!
 * When all active players have reached targetCards (7), advances to Final Betting.
 */
function setupNextHereYouGoPick(
  state: TableState,
  fromSeatIndex: number,
  targetCards: number,
): TableState {
  const active = getActiveSeats(state.seats);
  const needingCards = active.filter((s) => s.cards.length < targetCards);
  if (needingCards.length === 0) {
    const cleared: TableState = { ...state, hereYouGo: null };
    return advancePhase(
      pushAnnouncement(
        cleared,
        `Everyone now has ${targetCards} cards — Final Betting begins!`,
        "assertive",
      ),
    );
  }

  const pickerIndex = findNextSeatIndex(
    state.seats,
    fromSeatIndex,
    (s) => !s.folded && !s.sittingOut,
  );
  if (pickerIndex === -1) {
    return advancePhase({ ...state, hereYouGo: null });
  }

  const deck = [...state.deck];
  const drawn = deck.pop();
  if (!drawn) {
    return advancePhase({ ...state, hereYouGo: null });
  }

  const picker = state.seats[pickerIndex];
  const otherNeeding = active.filter(
    (s) => s.seatIndex !== pickerIndex && s.cards.length < targetCards,
  );
  const mustGive = picker.cards.length >= targetCards;
  const mustKeep = !mustGive && otherNeeding.length === 0;

  return pushAnnouncement(
    {
      ...state,
      deck,
      currentTurnIndex: pickerIndex,
      hereYouGo: {
        pickerSeatIndex: pickerIndex,
        drawnCard: { ...drawn, faceUp: false },
        step: "choose",
        recipientSeatIndex: null,
        mustKeep,
        mustGive,
        targetCards,
      },
      turnDeadlineMs: Date.now() + TURN_TIMER_MS,
    },
    mustGive
      ? `${picker.name} already has ${targetCards} cards and peeks at a card to pass to another player.`
      : mustKeep
        ? `${picker.name} peeks at a card — everyone else has ${targetCards}, so ${picker.name} must keep it face up.`
        : `${picker.name} peeks privately at a card — keep it face up or give it face down?`,
    "polite",
  );
}

/**
 * Here You Go!: picker chooses to Keep the card (flipped face up) or Give it to another seat (< 7 cards, kept face down).
 */
export function applyHereYouGoDecision(
  state: TableState,
  seatIndex: number,
  decision: { type: "keep" } | { type: "give"; targetSeatIndex: number },
): TableState {
  if (
    state.stage !== "playing" ||
    state.currentTurnIndex !== seatIndex ||
    !state.hereYouGo ||
    state.hereYouGo.step !== "choose" ||
    !state.hereYouGo.drawnCard
  ) {
    return state;
  }

  const hyg = state.hereYouGo;
  const drawn = hyg.drawnCard;
  if (!drawn) return state;
  const seats = state.seats.map((s) => ({ ...s, cards: [...s.cards] }));
  const picker = seats[seatIndex];

  let recipientSeatIndex: number;
  let announcementText: string;

  if (decision.type === "keep") {
    if (hyg.mustGive) return state;
    const faceUpCard: Card = { ...drawn, faceUp: true };
    picker.cards.push(faceUpCard);
    picker.lastAction = `Kept ${formatCardShort(faceUpCard)} face up`;
    recipientSeatIndex = seatIndex;
    announcementText = `${picker.name} kept ${formatCardShort(faceUpCard)} face up (${picker.cards.length}/${hyg.targetCards}).`;
  } else {
    if (hyg.mustKeep) return state;
    const target = seats[decision.targetSeatIndex];
    if (
      !target ||
      target.seatIndex === seatIndex ||
      target.folded ||
      target.sittingOut ||
      target.cards.length >= hyg.targetCards
    ) {
      return state;
    }
    const faceDownCard: Card = { ...drawn, faceUp: false };
    target.cards.push(faceDownCard);
    picker.lastAction = `Gave card to ${target.name}`;
    target.lastAction = `Received face-down card`;
    recipientSeatIndex = target.seatIndex;
    announcementText = `${picker.name} gave a face-down card to ${target.name} (${target.cards.length}/${hyg.targetCards}).`;
  }

  const nextBase: TableState = pushAnnouncement(
    {
      ...state,
      seats: seats.map((s) => ({ ...s, currentBet: 0, hasActedThisRound: false })),
      currentBet: 0,
      minRaise: state.ante * 2,
      openedThisRound: false,
      hereYouGo: {
        ...hyg,
        drawnCard: null,
        step: "recipient-bet",
        recipientSeatIndex,
      },
      currentTurnIndex: recipientSeatIndex,
      turnDeadlineMs: Date.now() + TURN_TIMER_MS,
    },
    announcementText,
    "polite",
  );

  // If the recipient cannot bet (all-in / 0 chips) or fewer than 2 players have chips to bet, move directly to the next pick
  const recipient = nextBase.seats[recipientSeatIndex];
  const bettingEligible = getBettingEligibleSeats(nextBase.seats);
  if (!recipient || recipient.allIn || recipient.chips <= 0 || bettingEligible.length <= 1) {
    return setupNextHereYouGoPick(nextBase, hyg.pickerSeatIndex, hyg.targetCards);
  }

  return nextBase;
}

/**
 * Here You Go!: the player who received/kept the card decides whether to bet or pass (no bet).
 */
export function applyHereYouGoRecipientBet(
  state: TableState,
  seatIndex: number,
  action: { type: "pass" } | { type: "bet"; amount: number } | { type: "all-in" },
): TableState {
  if (
    state.stage !== "playing" ||
    state.currentTurnIndex !== seatIndex ||
    !state.hereYouGo ||
    state.hereYouGo.step !== "recipient-bet"
  ) {
    return state;
  }

  const hyg = state.hereYouGo;
  const actor = state.seats[seatIndex];

  if (action.type === "pass") {
    const next = pushAnnouncement(
      {
        ...state,
        seats: state.seats.map((s, i) =>
          i === seatIndex ? { ...s, lastAction: "No bet" } : s,
        ),
      },
      `${actor.name} chose not to bet.`,
      "polite",
    );
    return setupNextHereYouGoPick(next, hyg.pickerSeatIndex, hyg.targetCards);
  }

  // Recipient chose to bet — launch a mini No-Limit betting round around the table!
  const withMiniBet: TableState = {
    ...state,
    hereYouGo: { ...hyg, step: "mini-betting" },
  };
  if (action.type === "all-in") {
    return applyBetAction(withMiniBet, seatIndex, { type: "all-in" });
  }
  return applyBetAction(withMiniBet, seatIndex, { type: "raise", amount: action.amount });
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
  if (phase.type === "pass-cards" && state.passCards) {
    const count = state.passCards.passCount;
    const autoIds = actor.cards.slice(0, count).map((c) => c.id);
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — auto-passed ${count} card${count > 1 ? "s" : ""} right.`,
      "assertive",
    );
    return applyPassCardsAction(ann, idx, autoIds);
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
  if (phase.type === "dealer-cross-flip") {
    const unflipped = state.communityCards.find((c) => !c.faceUp && c.position);
    if (unflipped?.position) {
      const ann = pushAnnouncement(
        state,
        `Turn timer expired for ${actor.name} — auto-flipped ${formatCrossPositionName(unflipped.position)}.`,
        "assertive",
      );
      return applyDealerCrossFlip(ann, idx, unflipped.position);
    }
    return advancePhase(state);
  }
  if (phase.type === "flip-to-beat") {
    if (state.flipToBeat?.step === "betting") {
      const toCall = Math.max(0, state.currentBet - actor.currentBet);
      const ann = pushAnnouncement(
        state,
        `Turn timer expired for ${actor.name} — auto-${toCall === 0 ? "checked" : "folded"}.`,
        "assertive",
      );
      return applyBetAction(ann, idx, toCall === 0 ? { type: "check" } : { type: "fold" });
    }
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — auto-flipped a card.`,
      "assertive",
    );
    return applyFlipToBeatAction(ann, idx);
  }
  if (phase.type === "offer-up-card" && state.cardOffer) {
    if (state.cardOffer.step === "recipient-bet") {
      const ann = pushAnnouncement(
        state,
        `Turn timer expired for ${actor.name} — auto-passed bet.`,
        "assertive",
      );
      return applyCardOfferRecipientBet(ann, idx, { type: "pass" });
    }
    if (state.cardOffer.step === "mini-betting") {
      const toCall = Math.max(0, state.currentBet - actor.currentBet);
      const ann = pushAnnouncement(
        state,
        `Turn timer expired for ${actor.name} — auto-${toCall === 0 ? "checked" : "folded"}.`,
        "assertive",
      );
      return applyBetAction(ann, idx, toCall === 0 ? { type: "check" } : { type: "fold" });
    }
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — auto-${state.cardOffer.mustTake ? "took" : "declined"} offered card.`,
      "assertive",
    );
    return applyCardOfferAction(ann, idx, state.cardOffer.mustTake ? "take" : "decline");
  }
  if (phase.type === "purchase-market" && state.purchaseMarket) {
    const cheapest = state.purchaseMarket.slots[0];
    const ann = pushAnnouncement(
      state,
      `Turn timer expired for ${actor.name} — auto-bought $${cheapest.price} card.`,
      "assertive",
    );
    return applyPurchaseCardAction(ann, idx, cheapest.id);
  }
  if (phase.type === "here-you-go" && state.hereYouGo) {
    const hyg = state.hereYouGo;
    if (hyg.step === "choose") {
      if (hyg.mustGive) {
        const target = state.seats.find(
          (s) => s.seatIndex !== idx && !s.folded && !s.sittingOut && s.cards.length < hyg.targetCards,
        );
        if (target) {
          const ann = pushAnnouncement(
            state,
            `Turn timer expired for ${actor.name} — auto-gave card to ${target.name}.`,
            "assertive",
          );
          return applyHereYouGoDecision(ann, idx, { type: "give", targetSeatIndex: target.seatIndex });
        }
      }
      const ann = pushAnnouncement(
        state,
        `Turn timer expired for ${actor.name} — auto-kept card face up.`,
        "assertive",
      );
      return applyHereYouGoDecision(ann, idx, { type: "keep" });
    }
    if (hyg.step === "recipient-bet") {
      const ann = pushAnnouncement(
        state,
        `Turn timer expired for ${actor.name} — chose no bet.`,
        "assertive",
      );
      return applyHereYouGoRecipientBet(ann, idx, { type: "pass" });
    }
    if (hyg.step === "mini-betting") {
      const toCall = Math.max(0, state.currentBet - actor.currentBet);
      const ann = pushAnnouncement(
        state,
        `Turn timer expired for ${actor.name} — auto-${toCall === 0 ? "checked" : "folded"}.`,
        "assertive",
      );
      return applyBetAction(ann, idx, toCall === 0 ? { type: "check" } : { type: "fold" });
    }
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
function resolveNoPairQualifier(state: TableState): TableState {
  const variant = getVariantById(state.variantId);
  const seats = state.seats.map((s) => ({
    ...s,
    cards: s.cards.map((c) => ({ ...c, faceUp: true, noPeek: false })),
    satOutByGhost: false,
  }));
  const active = getActiveSeats(seats);
  const seatSummaries: ShowdownSeatSummary[] = active.map((s) => ({
    seatId: s.id,
    seatName: s.name,
    evaluated: evaluateBestHand(s.cards, variant.wildCards.ranks),
    lowestHoleSpade: null,
    wonAmount: 0,
    winReason: [],
  }));
  const explanations = [
    `No player opened with a Pair. The entire $${state.pot} pot carries over — same dealer stays and everyone re-antes!`,
  ];
  return pushAnnouncement(
    {
      ...state,
      stage: "showdown",
      seats,
      carriedOverPot: state.pot,
      turnDeadlineMs: null,
      showdown: {
        headline: `No Pair Qualifier — $${state.pot} Carries Over`,
        explanations,
        potCarriedOver: state.pot,
        ghostWon: false,
        noQualifierType: "pair",
        satOutNextHandNames: [],
        seatSummaries,
        humanOutcome: "carryover",
        failureInsight:
          "Nobody opened with One Pair—the pot carries over with the same dealer and a fresh re-ante.",
      },
    },
    `No Pair Qualifier — $${state.pot} carries over with the same dealer.`,
    "assertive",
  );
}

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
            noQualifierType: "trips",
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
      const totalUnits = Math.floor(potItem.amount / CHIP_INCREMENT);
      const remainderLoose = potItem.amount - totalUnits * CHIP_INCREMENT;
      const highHalfUnits = Math.ceil(totalUnits / 2);
      const lowHalfUnits = totalUnits - highHalfUnits;
      const highHalf = highHalfUnits * CHIP_INCREMENT + remainderLoose;
      const lowHalf = lowHalfUnits * CHIP_INCREMENT;

      // Distribute high half in $5 chip increments
      const baseUnits = Math.floor(highHalfUnits / highWinners.length);
      let remUnits = highHalfUnits - baseUnits * highWinners.length;
      for (let wi = 0; wi < highWinners.length; wi++) {
        const w = highWinners[wi];
        const extraUnit = remUnits > 0 ? 1 : 0;
        if (remUnits > 0) remUnits--;
        const loose = wi === 0 ? remainderLoose : 0;
        awardChips(
          w.id,
          (baseUnits + extraUnit) * CHIP_INCREMENT + loose,
          `High Hand (${bestHighEval!.description})`,
        );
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
      const totalUnits = Math.floor(potItem.amount / CHIP_INCREMENT);
      const remainderLoose = potItem.amount - totalUnits * CHIP_INCREMENT;
      const baseUnits = Math.floor(totalUnits / highWinners.length);
      let remUnits = totalUnits - baseUnits * highWinners.length;
      for (let wi = 0; wi < highWinners.length; wi++) {
        const w = highWinners[wi];
        const extraUnit = remUnits > 0 ? 1 : 0;
        if (remUnits > 0) remUnits--;
        const loose = wi === 0 ? remainderLoose : 0;
        awardChips(w.id, (baseUnits + extraUnit) * CHIP_INCREMENT + loose, bestHighEval!.description);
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
  const sameDealerCarryover =
    state.carriedOverPot > 0 &&
    (Boolean(state.showdown?.ghostWon) ||
      state.variantId === "five-card-draw-pair-trips" ||
      state.variantId === "nighttime-baseball-extended");
  const nextHandNumber = state.handNumber + 1;

  // If human ran out of chips and no carryover, allow instant rebuy in solo mode
  const seats = state.seats.map((s) => {
    if (s.isHuman && s.chips <= 0 && !sameDealerCarryover) {
      return { ...s, chips: STARTING_STACK, sittingOut: false, satOutByGhost: false };
    }
    return s;
  });

  if (sameDealerCarryover) {
    // Restart same game with the SAME dealer, carried-over pot, and everyone re-anting!
    const restarted: TableState = {
      ...state,
      handNumber: nextHandNumber,
      seats,
      stage: "ante-banner",
      showdown: null,
    };
    return pushAnnouncement(
      restarted,
      `Restarting ${getVariantById(state.variantId).name} (same dealer) with $${state.carriedOverPot} carried-over pot — everyone re-antes!`,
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
    crossFlipOrder: undefined,
    ghostSeat: null,
    pot: 0,
    sidePots: [],
    cardOffer: null,
    paidExtraPrompt: null,
    flipToBeat: null,
    purchaseMarket: null,
    hereYouGo: null,
    showdown: null,
    stage: "variant-pick",
  };

  if (state.isDailyChallenge && state.dailySeed) {
    const dailyVariant = getDailyVariantForHand(state.dailySeed, nextHandNumber);
    return selectDealerVariant(nextState, dailyVariant);
  }

  if (state.isPracticeMode) {
    return pushAnnouncement(
      nextState,
      `Practice Hand #${nextHandNumber}: Choose any variant to play!`,
      "polite",
    );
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

  if (phase.type === "dealer-cross-flip") {
    const plannedPos =
      state.crossFlipOrder?.find((p) =>
        state.communityCards.some((c) => c.position === p && !c.faceUp),
      ) ?? state.communityCards.find((c) => !c.faceUp && c.position)?.position;
    return plannedPos ? applyDealerCrossFlip(state, idx, plannedPos) : advancePhase(state);
  }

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
    if (state.flipToBeat?.step === "betting") {
      // Standard betting decision using only visible/known cards
      const knownCards = seat.cards.filter((c) => !c.noPeek);
      const evalHand = evaluateBestHand(knownCards, variant.wildCards.ranks);
      const strength = Math.min(1, evalHand.category / 5 + (evalHand.score[1] ?? 7) / 40);
      const toCall = Math.max(0, state.currentBet - seat.currentBet);
      const roll = Math.random();
      const foldResistance = variant.ghostSeat?.enabled ? 0.15 : 0;

      if (toCall === 0) {
        if (strength > persona.tightness + 0.18 || roll < persona.bluffRate * 0.8) {
          const betSize = Math.min(
            seat.chips,
            roundToChipIncrement(
              Math.max(state.ante * 2, Math.round(state.pot * (0.3 + persona.aggression * 0.35))),
            ),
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
      return applyBetAction(state, idx, { type: "call" });
    }
    return applyFlipToBeatAction(state, idx);
  }

  if (phase.type === "offer-up-card" && state.cardOffer) {
    if (state.cardOffer.step === "recipient-bet") {
      const evalHand = evaluateBestHand(seat.cards, variant.wildCards.ranks);
      const strength = Math.min(1, evalHand.category / 5 + (evalHand.score[1] ?? 7) / 40);
      const roll = Math.random();
      if (
        seat.chips >= state.ante * 2 &&
        (strength > persona.tightness + 0.18 || roll < persona.bluffRate * 0.7)
      ) {
        const betSize = Math.min(
          seat.chips,
          roundToChipIncrement(
            Math.max(state.ante * 2, Math.round(state.pot * (0.3 + persona.aggression * 0.35))),
          ),
        );
        if (betSize >= seat.chips) {
          return applyCardOfferRecipientBet(state, idx, { type: "all-in" });
        }
        return applyCardOfferRecipientBet(state, idx, { type: "bet", amount: betSize });
      }
      return applyCardOfferRecipientBet(state, idx, { type: "pass" });
    }
    if (state.cardOffer.step === "mini-betting") {
      const evalHand = evaluateBestHand(seat.cards, variant.wildCards.ranks);
      const strength = Math.min(1, evalHand.category / 5 + (evalHand.score[1] ?? 7) / 40);
      const toCall = Math.max(0, state.currentBet - seat.currentBet);
      const potOdds = toCall / Math.max(1, state.pot + toCall);
      if (toCall === 0) return applyBetAction(state, idx, { type: "check" });
      if (strength < potOdds * persona.tightness && Math.random() > persona.bluffRate) {
        return applyBetAction(state, idx, { type: "fold" });
      }
      return applyBetAction(state, idx, { type: "call" });
    }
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
    const maxDiscard = phase.maxDiscard ?? 3;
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
      .slice(0, maxDiscard)
      .map((c) => c.id);
    return applyDrawAction(state, idx, discards);
  }

  if (phase.type === "pass-cards" && state.passCards) {
    const count = state.passCards.passCount;
    const rankCounts = new Map<number, number>();
    for (const c of seat.cards) {
      rankCounts.set(c.rank, (rankCounts.get(c.rank) ?? 0) + 1);
    }
    // Sort weakest cards first (unpaired low cards first, then paired lower ranks)
    const sortedWeakest = [...seat.cards].sort((a, b) => {
      const ca = rankCounts.get(a.rank) ?? 1;
      const cb = rankCounts.get(b.rank) ?? 1;
      if (ca !== cb) return ca - cb;
      return a.rank - b.rank;
    });
    const toPass = sortedWeakest.slice(0, count).map((c) => c.id);
    return applyPassCardsAction(state, idx, toPass);
  }

  if (phase.type === "purchase-market" && state.purchaseMarket) {
    const slots = state.purchaseMarket.slots;
    const faceUpSlots = slots.filter((sl) => sl.faceUp);
    const blindSlot = slots.find((sl) => !sl.faceUp);

    let bestSlot = faceUpSlots[0] ?? slots[0];
    let bestScore = -Infinity;
    for (const sl of faceUpSlots) {
      const evalWith = evaluateBestHand([...seat.cards, sl.card], variant.wildCards.ranks);
      const pairsHand = seat.cards.some((c) => c.rank === sl.card.rank);
      const suitMatch = seat.cards.filter((c) => c.suit === sl.card.suit).length >= 3;
      const value =
        evalWith.category * 28 +
        (pairsHand ? 18 : 0) +
        (suitMatch ? 12 : 0) +
        sl.card.rank -
        sl.price * (1.1 - persona.aggression * 0.4);
      if (value > bestScore) {
        bestScore = value;
        bestSlot = sl;
      }
    }

    if (
      blindSlot &&
      seat.chips >= blindSlot.price * 4 &&
      bestScore < 16 &&
      Math.random() < 0.18 + persona.bluffRate * 0.6
    ) {
      return applyPurchaseCardAction(state, idx, blindSlot.id);
    }

    return applyPurchaseCardAction(state, idx, bestSlot.id);
  }

  if (phase.type === "here-you-go" && state.hereYouGo) {
    const hyg = state.hereYouGo;
    if (hyg.step === "choose" && hyg.drawnCard) {
      if (hyg.mustKeep) {
        return applyHereYouGoDecision(state, idx, { type: "keep" });
      }
      const eligibleTargets = state.seats.filter(
        (s) => s.seatIndex !== idx && !s.folded && !s.sittingOut && s.cards.length < hyg.targetCards,
      );
      if (hyg.mustGive && eligibleTargets.length > 0) {
        const target = eligibleTargets[Math.floor(Math.random() * eligibleTargets.length)];
        return applyHereYouGoDecision(state, idx, {
          type: "give",
          targetSeatIndex: target.seatIndex,
        });
      }
      const drawn = hyg.drawnCard;
      const helpsMe =
        seat.cards.some((c) => c.rank === drawn.rank) ||
        drawn.rank >= 12 ||
        seat.cards.filter((c) => c.suit === drawn.suit).length >= 3;
      if (helpsMe || eligibleTargets.length === 0) {
        return applyHereYouGoDecision(state, idx, { type: "keep" });
      }
      const target = eligibleTargets[Math.floor(Math.random() * eligibleTargets.length)];
      return applyHereYouGoDecision(state, idx, {
        type: "give",
        targetSeatIndex: target.seatIndex,
      });
    }

    if (hyg.step === "recipient-bet") {
      const evalHand = evaluateBestHand(seat.cards, variant.wildCards.ranks);
      const strength = Math.min(1, evalHand.category / 5 + (evalHand.score[1] ?? 7) / 40);
      const roll = Math.random();
      if (
        seat.chips >= state.ante * 2 &&
        (strength > persona.tightness + 0.18 || roll < persona.bluffRate * 0.7)
      ) {
        const betSize = Math.min(
          seat.chips,
          roundToChipIncrement(
            Math.max(state.ante * 2, Math.round(state.pot * (0.3 + persona.aggression * 0.35))),
          ),
        );
        if (betSize >= seat.chips) {
          return applyHereYouGoRecipientBet(state, idx, { type: "all-in" });
        }
        return applyHereYouGoRecipientBet(state, idx, { type: "bet", amount: betSize });
      }
      return applyHereYouGoRecipientBet(state, idx, { type: "pass" });
    }

    if (hyg.step === "mini-betting") {
      const evalHand = evaluateBestHand(seat.cards, variant.wildCards.ranks);
      const strength = Math.min(1, evalHand.category / 5 + (evalHand.score[1] ?? 7) / 40);
      const toCall = Math.max(0, state.currentBet - seat.currentBet);
      const potOdds = toCall / Math.max(1, state.pot + toCall);
      if (toCall === 0) {
        return applyBetAction(state, idx, { type: "check" });
      }
      if (strength < potOdds * persona.tightness && Math.random() > persona.bluffRate) {
        return applyBetAction(state, idx, { type: "fold" });
      }
      return applyBetAction(state, idx, { type: "call" });
    }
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
          roundToChipIncrement(
            Math.max(state.ante * 2, Math.round(state.pot * (0.35 + persona.aggression * 0.4))),
          ),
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
        roundToChipIncrement(
          state.currentBet + Math.max(state.minRaise, Math.round(state.pot * 0.5)),
        ),
      );
      return applyBetAction(state, idx, { type: "raise", amount: raiseTarget });
    }

    return applyBetAction(state, idx, { type: "call" });
  }

  return advancePhase(state);
}
