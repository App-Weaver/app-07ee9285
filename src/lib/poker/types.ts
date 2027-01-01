export type Suit = "spades" | "hearts" | "diamonds" | "clubs";

export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14; // 11=J, 12=Q, 13=K, 14=A

export interface Card {
  id: string;
  rank: Rank;
  suit: Suit;
  faceUp: boolean;
  /** True when the card is in No Peeky Rafiki and hidden even from its owner until flipped */
  noPeek?: boolean;
  /** Optional cross position label */
  position?: CrossPosition;
}

export type CrossPosition = "center" | "north" | "east" | "south" | "west";

export type HandCategory =
  | 0 // High Card
  | 1 // One Pair
  | 2 // Two Pair
  | 3 // Three of a Kind
  | 4 // Straight
  | 5 // Flush
  | 6 // Full House
  | 7 // Four of a Kind
  | 8 // Straight Flush
  | 9 // Royal Flush
  | 10; // Five of a Kind (wild cards)

export interface WildSubstitution {
  original: Card;
  asRank: Rank;
  asSuit: Suit;
}

export interface EvaluatedHand {
  category: HandCategory;
  categoryName: string;
  description: string;
  /** Lexicographic comparison score array */
  score: number[];
  bestFive: Card[];
  wildSubstitutions: WildSubstitution[];
  wildExplanation: string | null;
}

export type PhaseStepType =
  | "deal-initial"
  | "deal-card"
  | "choose-flip"
  | "flip-to-beat"
  | "offer-up-card"
  | "purchase-market"
  | "here-you-go"
  | "community-flip"
  | "dealer-cross-flip"
  | "draw"
  | "pass-cards"
  | "bet"
  | "choose-line"
  | "showdown";

export interface PhaseStep {
  id: string;
  type: PhaseStepType;
  label: string;
  /** For deal-card */
  count?: number;
  faceUp?: boolean;
  /** For community-flip */
  positions?: CrossPosition[];
  flipCount?: number;
  /** For bet */
  minHandToOpen?: HandCategory;
  /** Optional shift in starting bidder from deal order #1 (used by Pass 3-2-1 / Pass 1-2-3) */
  betStarterShift?: number;
  /** For draw */
  maxDiscard?: number;
  /** For pass-cards */
  passCount?: number;
  /** For offer-up-card */
  upCardRound?: number;
}

export interface VariantRulesText {
  overview: string;
  deal: string;
  specialRules: string[];
  wildCards: string;
  extraCosts: string;
  handRankings: string;
}

export interface VariantDefinition {
  id: string;
  name: string;
  shortName: string;
  status: "playable" | "unconfigured";
  statusNote?: string;
  tagline: string;
  category: "holdem-community" | "draw" | "stud" | "wild-novelty" | "house";
  deck: {
    suits: Suit[];
    ranks: Rank[];
    decks: number;
  };
  wildCards: {
    ranks: Rank[];
    description: string;
  };
  privateCards: {
    initialDown: number;
    initialUp: number;
    maxPrivate: number;
    noPeek?: boolean;
  };
  communityCards: {
    layout: "none" | "line" | "cross";
    count: number;
    positions?: CrossPosition[];
  };
  drawPhases: {
    maxDiscard: number;
    label: string;
  }[];
  paidExtraActions: {
    triggerRank: Rank;
    costMultiplierOfAnte: number;
    label: string;
    description: string;
  }[];
  bettingRounds: {
    name: string;
    minHandToOpen?: HandCategory;
  }[];
  handRanking: {
    type: "standard-high";
    minHandToWin?: HandCategory;
    chooseLine?: "cross";
  };
  splitPot: {
    type: "none" | "lowest-spade-hole";
    description: string;
  };
  ghostSeat?: {
    enabled: boolean;
    carryPotOnWin: boolean;
    sitOutFoldedOnRestart: boolean;
  };
  cardOffer?: {
    upCardsPerPlayer: number;
    maxDeclinesBeforeForced: number;
    finalHiddenCard: boolean;
  };
  purchaseMarket?: {
    faceUpPrices: number[];
    faceDownPrice: number;
    targetCards: number;
  };
  hereYouGo?: {
    targetCards: number;
  };
  phases: PhaseStep[];
  rules: VariantRulesText;
}

export type CpuDifficulty = "rookie" | "casual" | "tight" | "tricky" | "aggressive" | "pro" | "shark";

export interface SeatState {
  id: string;
  seatIndex: number;
  name: string;
  isHuman: boolean;
  isCpu: boolean;
  difficulty?: CpuDifficulty;
  chips: number;
  cards: Card[];
  folded: boolean;
  allIn: boolean;
  sittingOut: boolean;
  /** Sat out specifically because they folded before a Ghost Seat win */
  satOutByGhost: boolean;
  currentBet: number;
  totalContribution: number;
  hasActedThisRound: boolean;
  lastAction?: string;
  /** For Cross Game showdown line choice */
  chosenLine?: "vertical" | "horizontal";
}

export interface GhostSeatState {
  enabled: boolean;
  name: string;
  cards: Card[];
  revealed: boolean;
  evaluated?: EvaluatedHand;
  wonHand?: boolean;
}

export interface SidePot {
  amount: number;
  eligibleSeatIds: string[];
  label: string;
}

export interface CardOfferState {
  card: Card;
  offeredToSeatIndex: number;
  declines: number;
  maxDeclines: number;
  mustTake: boolean;
  receivedThisRound: string[];
  roundIndex: number;
  step: "offer" | "recipient-bet" | "mini-betting";
  recipientSeatIndex: number | null;
}

export interface PaidExtraPrompt {
  seatIndex: number;
  triggerCard: Card;
  cost: number;
  label: string;
  description: string;
}

export interface FlipToBeatState {
  targetHand: EvaluatedHand | null;
  /** Seat index holding the highest visible hand, -1 for Ghost Seat, or -2 for dealer opening card */
  targetSeatIndex: number | null;
  /** Separate opening card flipped by the dealer that Player 1 must beat */
  openingCard?: Card;
  step: "flip" | "betting";
  /** Seat index (or -1 for Ghost Seat) who most recently flipped */
  lastFlipperIndex: number;
  betTriggerReason?: string;
  actedThisCycle: string[];
}

export interface PassCardsState {
  passCount: number;
  /** Map of seatId -> selected card IDs to pass to the player on their right */
  selections: Record<string, string[]>;
}

export interface PurchaseMarketSlot {
  id: string;
  price: number;
  faceUp: boolean;
  card: Card;
}

export interface PurchaseMarketState {
  slots: PurchaseMarketSlot[];
  targetCards: number;
}

export interface HereYouGoState {
  pickerSeatIndex: number;
  drawnCard: Card | null;
  step: "choose" | "recipient-bet" | "mini-betting";
  recipientSeatIndex: number | null;
  mustKeep: boolean;
  mustGive: boolean;
  targetCards: number;
}

export interface ShowdownSeatSummary {
  seatId: string;
  seatName: string;
  evaluated: EvaluatedHand;
  lowestHoleSpade: Card | null;
  chosenLine?: "vertical" | "horizontal";
  wonAmount: number;
  winReason: string[];
}

export interface ShowdownSummary {
  headline: string;
  explanations: string[];
  potCarriedOver: number;
  ghostWon: boolean;
  noQualifierType?: "pair" | "trips";
  satOutNextHandNames: string[];
  seatSummaries: ShowdownSeatSummary[];
  humanOutcome: "won" | "split" | "lost" | "folded" | "carryover";
  failureInsight?: string;
}

export interface AnnouncementItem {
  id: string;
  text: string;
  priority: "polite" | "assertive";
  timestamp: number;
}

export type GameStage =
  | "variant-pick"
  | "ante-banner"
  | "playing"
  | "showdown"
  | "match-over";

export interface TableState {
  handNumber: number;
  stage: GameStage;
  variantId: string;
  dealerIndex: number;
  ante: number;
  carriedOverPot: number;
  pot: number;
  sidePots: SidePot[];
  deck: Card[];
  communityCards: Card[];
  seats: SeatState[];
  ghostSeat: GhostSeatState | null;
  phaseIndex: number;
  currentTurnIndex: number;
  currentBet: number;
  minRaise: number;
  openedThisRound: boolean;
  cardOffer: CardOfferState | null;
  paidExtraPrompt: PaidExtraPrompt | null;
  flipToBeat: FlipToBeatState | null;
  purchaseMarket: PurchaseMarketState | null;
  hereYouGo: HereYouGoState | null;
  passCards?: PassCardsState | null;
  pendingDrawSelection: string[];
  turnDeadlineMs: number | null;
  showdown: ShowdownSummary | null;
  announcements: AnnouncementItem[];
  actionLog: string[];
  isDailyChallenge?: boolean;
  dailySeed?: string;
  /** Local-only Practice Mode: human can pick any variant on every hand */
  isPracticeMode?: boolean;
  /** Planned Cross flip order when a CPU is dealer (ends alternating axes, then center last) */
  crossFlipOrder?: CrossPosition[];
}

export interface MetaProgress {
  bankroll: number;
  highestBankroll: number;
  handsPlayed: number;
  handsWon: number;
  biggestPotWon: number;
  variantsPlayed: string[];
  variantsWon: string[];
  checkInDays: string[];
  dailyCompletedDates: string[];
  dailyBestScoreByDate: Record<string, number>;
}
