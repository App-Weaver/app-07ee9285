import type {
  Card,
  CrossPosition,
  EvaluatedHand,
  HandCategory,
  Rank,
  Suit,
  WildSubstitution,
} from "./types";

export const SUITS: Suit[] = ["spades", "hearts", "diamonds", "clubs"];
export const RANKS: Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export function formatRank(rank: Rank): string {
  switch (rank) {
    case 14:
      return "A";
    case 13:
      return "K";
    case 12:
      return "Q";
    case 11:
      return "J";
    default:
      return String(rank);
  }
}

export function formatRankWord(rank: Rank): string {
  switch (rank) {
    case 14:
      return "Ace";
    case 13:
      return "King";
    case 12:
      return "Queen";
    case 11:
      return "Jack";
    case 10:
      return "Ten";
    case 9:
      return "Nine";
    case 8:
      return "Eight";
    case 7:
      return "Seven";
    case 6:
      return "Six";
    case 5:
      return "Five";
    case 4:
      return "Four";
    case 3:
      return "Three";
    case 2:
      return "Two";
  }
}

export function formatSuitSymbol(suit: Suit): string {
  switch (suit) {
    case "spades":
      return "♠";
    case "hearts":
      return "♥";
    case "diamonds":
      return "♦";
    case "clubs":
      return "♣";
  }
}

export function formatSuitName(suit: Suit): string {
  switch (suit) {
    case "spades":
      return "Spades";
    case "hearts":
      return "Hearts";
    case "diamonds":
      return "Diamonds";
    case "clubs":
      return "Clubs";
  }
}

export function formatCardShort(card: Pick<Card, "rank" | "suit">): string {
  return `${formatRank(card.rank)}${formatSuitSymbol(card.suit)}`;
}

export function formatCardAccessible(card: Pick<Card, "rank" | "suit">): string {
  return `${formatRankWord(card.rank)} of ${formatSuitName(card.suit)}`;
}

export function categoryName(category: HandCategory): string {
  switch (category) {
    case 10:
      return "Five of a Kind";
    case 9:
      return "Royal Flush";
    case 8:
      return "Straight Flush";
    case 7:
      return "Four of a Kind";
    case 6:
      return "Full House";
    case 5:
      return "Flush";
    case 4:
      return "Straight";
    case 3:
      return "Three of a Kind";
    case 2:
      return "Two Pair";
    case 1:
      return "One Pair";
    default:
      return "High Card";
  }
}

export function compareScores(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

export function compareHands(a: EvaluatedHand, b: EvaluatedHand): number {
  return compareScores(a.score, b.score);
}

function formatWildExplanation(subs: WildSubstitution[]): string | null {
  if (subs.length === 0) return null;
  return subs
    .map(
      (s) =>
        `${formatCardShort(s.original)} wild as ${formatRank(s.asRank)}${formatSuitSymbol(s.asSuit)}`,
    )
    .join(", ");
}

function evaluateFiveNatural(cards: Card[]): EvaluatedHand {
  const sorted = [...cards].sort((a, b) => b.rank - a.rank);
  const ranks = sorted.map((c) => c.rank);
  const counts = new Map<Rank, number>();
  for (const r of ranks) {
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }

  const groups = Array.from(counts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0] - a[0];
  });

  const isFlush = sorted.every((c) => c.suit === sorted[0].suit);

  // Straight check
  const uniqueRanks = Array.from(new Set(ranks)).sort((a, b) => b - a);
  let straightHigh = 0;
  if (uniqueRanks.length === 5) {
    if (uniqueRanks[0] - uniqueRanks[4] === 4) {
      straightHigh = uniqueRanks[0];
    } else if (
      uniqueRanks[0] === 14 &&
      uniqueRanks[1] === 5 &&
      uniqueRanks[2] === 4 &&
      uniqueRanks[3] === 3 &&
      uniqueRanks[4] === 2
    ) {
      straightHigh = 5;
    }
  }

  if (isFlush && straightHigh > 0) {
    if (straightHigh === 14) {
      return {
        category: 9,
        categoryName: "Royal Flush",
        description: `Royal Flush (${formatSuitName(sorted[0].suit)})`,
        score: [9, 14],
        bestFive: sorted,
        wildSubstitutions: [],
        wildExplanation: null,
      };
    }
    return {
      category: 8,
      categoryName: "Straight Flush",
      description: `Straight Flush, ${formatRankWord(straightHigh as Rank)} High`,
      score: [8, straightHigh],
      bestFive: sorted,
      wildSubstitutions: [],
      wildExplanation: null,
    };
  }

  if (groups[0][1] === 4) {
    const quad = groups[0][0];
    const kicker = groups[1][0];
    return {
      category: 7,
      categoryName: "Four of a Kind",
      description: `Four of a Kind, ${formatRankWord(quad)}s`,
      score: [7, quad, kicker],
      bestFive: sorted,
      wildSubstitutions: [],
      wildExplanation: null,
    };
  }

  if (groups[0][1] === 3 && groups[1]?.[1] === 2) {
    const trips = groups[0][0];
    const pair = groups[1][0];
    return {
      category: 6,
      categoryName: "Full House",
      description: `Full House, ${formatRankWord(trips)}s full of ${formatRankWord(pair)}s`,
      score: [6, trips, pair],
      bestFive: sorted,
      wildSubstitutions: [],
      wildExplanation: null,
    };
  }

  if (isFlush) {
    return {
      category: 5,
      categoryName: "Flush",
      description: `Flush, ${formatRankWord(ranks[0])} High`,
      score: [5, ...ranks],
      bestFive: sorted,
      wildSubstitutions: [],
      wildExplanation: null,
    };
  }

  if (straightHigh > 0) {
    return {
      category: 4,
      categoryName: "Straight",
      description: `Straight, ${formatRankWord(straightHigh as Rank)} High`,
      score: [4, straightHigh],
      bestFive: sorted,
      wildSubstitutions: [],
      wildExplanation: null,
    };
  }

  if (groups[0][1] === 3) {
    const trips = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 3,
      categoryName: "Three of a Kind",
      description: `Three of a Kind, ${formatRankWord(trips)}s`,
      score: [3, trips, ...kickers],
      bestFive: sorted,
      wildSubstitutions: [],
      wildExplanation: null,
    };
  }

  if (groups[0][1] === 2 && groups[1]?.[1] === 2) {
    const highPair = groups[0][0];
    const lowPair = groups[1][0];
    const kicker = groups[2][0];
    return {
      category: 2,
      categoryName: "Two Pair",
      description: `Two Pair, ${formatRankWord(highPair)}s & ${formatRankWord(lowPair)}s`,
      score: [2, highPair, lowPair, kicker],
      bestFive: sorted,
      wildSubstitutions: [],
      wildExplanation: null,
    };
  }

  if (groups[0][1] === 2) {
    const pair = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 1,
      categoryName: "One Pair",
      description: `Pair of ${formatRankWord(pair)}s`,
      score: [1, pair, ...kickers],
      bestFive: sorted,
      wildSubstitutions: [],
      wildExplanation: null,
    };
  }

  return {
    category: 0,
    categoryName: "High Card",
    description: `${formatRankWord(ranks[0])} High`,
    score: [0, ...ranks],
    bestFive: sorted,
    wildSubstitutions: [],
    wildExplanation: null,
  };
}

/**
 * Directly evaluates 5 cards where `wilds` can substitute for any rank/suit.
 * Fast O(1) constructive solver that also yields human-readable wild substitutions.
 */
function evaluateFiveWithWilds(naturals: Card[], wilds: Card[]): EvaluatedHand {
  if (wilds.length === 0) {
    return evaluateFiveNatural(naturals);
  }

  const wCount = wilds.length;
  const sortedNat = [...naturals].sort((a, b) => b.rank - a.rank);
  const rankCounts = new Map<Rank, Card[]>();
  for (const c of sortedNat) {
    const list = rankCounts.get(c.rank) ?? [];
    list.push(c);
    rankCounts.set(c.rank, list);
  }

  const pickUnusedSuit = (rank: Rank, usedSuits: Set<Suit>): Suit => {
    for (const s of SUITS) {
      if (!usedSuits.has(s)) {
        usedSuits.add(s);
        return s;
      }
    }
    return "spades";
  };

  // 1. Five of a Kind (category 10)
  if (wCount === 5) {
    const subs: WildSubstitution[] = wilds.map((w, i) => ({
      original: w,
      asRank: 14,
      asSuit: SUITS[i % 4],
    }));
    return {
      category: 10,
      categoryName: "Five of a Kind",
      description: "Five of a Kind, Aces",
      score: [10, 14],
      bestFive: [...naturals, ...wilds],
      wildSubstitutions: subs,
      wildExplanation: formatWildExplanation(subs),
    };
  }
  for (const r of [...RANKS].reverse()) {
    const have = rankCounts.get(r)?.length ?? 0;
    if (have + wCount >= 5 && naturals.every((c) => c.rank === r)) {
      const usedSuits = new Set<Suit>(naturals.map((c) => c.suit));
      const subs: WildSubstitution[] = wilds.map((w) => ({
        original: w,
        asRank: r,
        asSuit: pickUnusedSuit(r, usedSuits),
      }));
      return {
        category: 10,
        categoryName: "Five of a Kind",
        description: `Five of a Kind, ${formatRankWord(r)}s`,
        score: [10, r],
        bestFive: [...sortedNat, ...wilds],
        wildSubstitutions: subs,
        wildExplanation: formatWildExplanation(subs),
      };
    }
  }

  // 2. Royal Flush (9) & Straight Flush (8)
  const allSameSuit =
    sortedNat.length === 0 || sortedNat.every((c) => c.suit === sortedNat[0].suit);
  if (allSameSuit) {
    const suit: Suit = sortedNat[0]?.suit ?? "spades";
    const natRanks = new Set(sortedNat.map((c) => c.rank));
    if (natRanks.size === sortedNat.length) {
      const windows: Rank[][] = [
        [14, 13, 12, 11, 10],
        [13, 12, 11, 10, 9],
        [12, 11, 10, 9, 8],
        [11, 10, 9, 8, 7],
        [10, 9, 8, 7, 6],
        [9, 8, 7, 6, 5],
        [8, 7, 6, 5, 4],
        [7, 6, 5, 4, 3],
        [6, 5, 4, 3, 2],
        [5, 4, 3, 2, 14],
      ];
      for (const win of windows) {
        if (sortedNat.every((c) => win.includes(c.rank))) {
          const missing = win.filter((r) => !natRanks.has(r));
          if (missing.length === wCount) {
            const subs: WildSubstitution[] = wilds.map((w, idx) => ({
              original: w,
              asRank: missing[idx],
              asSuit: suit,
            }));
            const high = win[0];
            if (high === 14) {
              return {
                category: 9,
                categoryName: "Royal Flush",
                description: `Royal Flush (${formatSuitName(suit)})`,
                score: [9, 14],
                bestFive: [...sortedNat, ...wilds],
                wildSubstitutions: subs,
                wildExplanation: formatWildExplanation(subs),
              };
            }
            return {
              category: 8,
              categoryName: "Straight Flush",
              description: `Straight Flush, ${formatRankWord(high)} High`,
              score: [8, high],
              bestFive: [...sortedNat, ...wilds],
              wildSubstitutions: subs,
              wildExplanation: formatWildExplanation(subs),
            };
          }
        }
      }
    }
  }

  // 3. Four of a Kind (7)
  for (const r of [...RANKS].reverse()) {
    const have = rankCounts.get(r)?.length ?? 0;
    const needed = Math.max(0, 4 - have);
    if (needed <= wCount) {
      const others = sortedNat.filter((c) => c.rank !== r);
      const remainingWilds = wCount - needed;
      if (others.length + remainingWilds === 1) {
        const kickerRank: Rank = remainingWilds === 1 ? (r === 14 ? 13 : 14) : others[0].rank;
        const usedSuits = new Set<Suit>((rankCounts.get(r) ?? []).map((c) => c.suit));
        const subs: WildSubstitution[] = [];
        for (let i = 0; i < needed; i++) {
          subs.push({
            original: wilds[i],
            asRank: r,
            asSuit: pickUnusedSuit(r, usedSuits),
          });
        }
        if (remainingWilds === 1) {
          subs.push({
            original: wilds[needed],
            asRank: kickerRank,
            asSuit: "spades",
          });
        }
        return {
          category: 7,
          categoryName: "Four of a Kind",
          description: `Four of a Kind, ${formatRankWord(r)}s`,
          score: [7, r, kickerRank],
          bestFive: [...sortedNat, ...wilds],
          wildSubstitutions: subs,
          wildExplanation: formatWildExplanation(subs),
        };
      }
    }
  }

  // 4. Full House (6)
  for (const tripRank of [...RANKS].reverse()) {
    for (const pairRank of [...RANKS].reverse()) {
      if (tripRank === pairRank) continue;
      if (sortedNat.some((c) => c.rank !== tripRank && c.rank !== pairRank)) continue;
      const haveTrips = rankCounts.get(tripRank)?.length ?? 0;
      const havePair = rankCounts.get(pairRank)?.length ?? 0;
      if (haveTrips <= 3 && havePair <= 2 && 3 - haveTrips + (2 - havePair) === wCount) {
        const subs: WildSubstitution[] = [];
        let wi = 0;
        const tripSuits = new Set<Suit>((rankCounts.get(tripRank) ?? []).map((c) => c.suit));
        for (let i = 0; i < 3 - haveTrips; i++) {
          subs.push({
            original: wilds[wi++],
            asRank: tripRank,
            asSuit: pickUnusedSuit(tripRank, tripSuits),
          });
        }
        const pairSuits = new Set<Suit>((rankCounts.get(pairRank) ?? []).map((c) => c.suit));
        for (let i = 0; i < 2 - havePair; i++) {
          subs.push({
            original: wilds[wi++],
            asRank: pairRank,
            asSuit: pickUnusedSuit(pairRank, pairSuits),
          });
        }
        return {
          category: 6,
          categoryName: "Full House",
          description: `Full House, ${formatRankWord(tripRank)}s full of ${formatRankWord(pairRank)}s`,
          score: [6, tripRank, pairRank],
          bestFive: [...sortedNat, ...wilds],
          wildSubstitutions: subs,
          wildExplanation: formatWildExplanation(subs),
        };
      }
    }
  }

  // 5. Flush (5)
  if (allSameSuit) {
    const suit: Suit = sortedNat[0]?.suit ?? "spades";
    const natRanks = new Set(sortedNat.map((c) => c.rank));
    const fillRanks: Rank[] = [];
    for (const r of [...RANKS].reverse()) {
      if (fillRanks.length === wCount) break;
      if (!natRanks.has(r)) fillRanks.push(r);
    }
    const allRanks = [...sortedNat.map((c) => c.rank), ...fillRanks].sort((a, b) => b - a);
    const subs: WildSubstitution[] = wilds.map((w, i) => ({
      original: w,
      asRank: fillRanks[i] ?? 14,
      asSuit: suit,
    }));
    return {
      category: 5,
      categoryName: "Flush",
      description: `Flush, ${formatRankWord(allRanks[0])} High`,
      score: [5, ...allRanks],
      bestFive: [...sortedNat, ...wilds],
      wildSubstitutions: subs,
      wildExplanation: formatWildExplanation(subs),
    };
  }

  // 6. Straight (4)
  const natRankSet = new Set(sortedNat.map((c) => c.rank));
  if (natRankSet.size === sortedNat.length) {
    const windows: Rank[][] = [
      [14, 13, 12, 11, 10],
      [13, 12, 11, 10, 9],
      [12, 11, 10, 9, 8],
      [11, 10, 9, 8, 7],
      [10, 9, 8, 7, 6],
      [9, 8, 7, 6, 5],
      [8, 7, 6, 5, 4],
      [7, 6, 5, 4, 3],
      [6, 5, 4, 3, 2],
      [5, 4, 3, 2, 14],
    ];
    for (const win of windows) {
      if (sortedNat.every((c) => win.includes(c.rank))) {
        const missing = win.filter((r) => !natRankSet.has(r));
        if (missing.length === wCount) {
          const subs: WildSubstitution[] = wilds.map((w, idx) => ({
            original: w,
            asRank: missing[idx],
            asSuit: "spades",
          }));
          const high = win[0];
          return {
            category: 4,
            categoryName: "Straight",
            description: `Straight, ${formatRankWord(high)} High`,
            score: [4, high],
            bestFive: [...sortedNat, ...wilds],
            wildSubstitutions: subs,
            wildExplanation: formatWildExplanation(subs),
          };
        }
      }
    }
  }

  // 7. Three of a Kind (3)
  for (const r of [...RANKS].reverse()) {
    const have = rankCounts.get(r)?.length ?? 0;
    const needed = Math.max(0, 3 - have);
    if (needed <= wCount) {
      const others = sortedNat.filter((c) => c.rank !== r);
      const remWilds = wCount - needed;
      if (others.length + remWilds === 2) {
        const kickerRanks: Rank[] = [...others.map((c) => c.rank)];
        const subs: WildSubstitution[] = [];
        const usedSuits = new Set<Suit>((rankCounts.get(r) ?? []).map((c) => c.suit));
        for (let i = 0; i < needed; i++) {
          subs.push({
            original: wilds[i],
            asRank: r,
            asSuit: pickUnusedSuit(r, usedSuits),
          });
        }
        for (let i = 0; i < remWilds; i++) {
          const kr: Rank = r === 14 ? 13 : 14;
          kickerRanks.push(kr);
          subs.push({ original: wilds[needed + i], asRank: kr, asSuit: "spades" });
        }
        kickerRanks.sort((a, b) => b - a);
        return {
          category: 3,
          categoryName: "Three of a Kind",
          description: `Three of a Kind, ${formatRankWord(r)}s`,
          score: [3, r, ...kickerRanks],
          bestFive: [...sortedNat, ...wilds],
          wildSubstitutions: subs,
          wildExplanation: formatWildExplanation(subs),
        };
      }
    }
  }

  // 8. One Pair (1) — with >= 1 wild you always make at least One Pair!
  const bestPairRank: Rank = sortedNat[0]?.rank ?? 14;
  const kickers = sortedNat.slice(1).map((c) => c.rank);
  const subs: WildSubstitution[] = wilds.map((w) => ({
    original: w,
    asRank: bestPairRank,
    asSuit: sortedNat[0]?.suit === "spades" ? "hearts" : "spades",
  }));
  return {
    category: 1,
    categoryName: "One Pair",
    description: `Pair of ${formatRankWord(bestPairRank)}s`,
    score: [1, bestPairRank, ...kickers],
    bestFive: [...sortedNat, ...wilds],
    wildSubstitutions: subs,
    wildExplanation: formatWildExplanation(subs),
  };
}

function combinations<T>(arr: T[], k: number): T[][] {
  const result: T[][] = [];
  function helper(start: number, combo: T[]) {
    if (combo.length === k) {
      result.push([...combo]);
      return;
    }
    for (let i = start; i <= arr.length - (k - combo.length); i++) {
      combo.push(arr[i]);
      helper(i + 1, combo);
      combo.pop();
    }
  }
  helper(0, []);
  return result;
}

/**
 * Evaluates the best 5-card hand from any pool of cards (1 to 10 cards),
 * honoring wildRanks (e.g. [3, 9] for Nighttime Baseball).
 */
export function evaluateBestHand(cards: Card[], wildRanks: Rank[] = []): EvaluatedHand {
  if (cards.length === 0) {
    return {
      category: 0,
      categoryName: "High Card",
      description: "No cards",
      score: [0, 0],
      bestFive: [],
      wildSubstitutions: [],
      wildExplanation: null,
    };
  }

  // Partial hand (< 5 cards) for flip-to-beat comparisons
  if (cards.length < 5) {
    return evaluatePartialHand(cards, wildRanks);
  }

  const wildSet = new Set(wildRanks);
  const combos = cards.length === 5 ? [cards] : combinations(cards, 5);
  let best: EvaluatedHand | null = null;

  for (const five of combos) {
    const wilds: Card[] = [];
    const naturals: Card[] = [];
    for (const c of five) {
      if (wildSet.has(c.rank)) wilds.push(c);
      else naturals.push(c);
    }
    const evaluated = evaluateFiveWithWilds(naturals, wilds);
    if (!best || compareHands(evaluated, best) > 0) {
      best = evaluated;
    }
  }

  return best!;
}

/**
 * Evaluates 1–4 visible cards for Nighttime Baseball / No Peeky Rafiki flip-to-beat.
 */
export function evaluatePartialHand(cards: Card[], wildRanks: Rank[] = []): EvaluatedHand {
  const wildSet = new Set(wildRanks);
  const wilds = cards.filter((c) => wildSet.has(c.rank));
  const naturals = cards
    .filter((c) => !wildSet.has(c.rank))
    .sort((a, b) => b.rank - a.rank);
  const wCount = wilds.length;

  const counts = new Map<Rank, number>();
  for (const c of naturals) {
    counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  }

  const groups = Array.from(counts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0] - a[0];
  });

  if (groups.length === 0) {
    // Only wild cards visible!
    const cat: HandCategory = wCount >= 4 ? 7 : wCount === 3 ? 3 : wCount === 2 ? 1 : 0;
    const subs: WildSubstitution[] = wilds.map((w, i) => ({
      original: w,
      asRank: 14,
      asSuit: SUITS[i % 4],
    }));
    return {
      category: cat,
      categoryName: categoryName(cat),
      description:
        cat === 7
          ? "Four Aces (wild)"
          : cat === 3
            ? "Three Aces (wild)"
            : cat === 1
              ? "Pair of Aces (wild)"
              : "Ace High (wild)",
      score: [cat, 14],
      bestFive: cards,
      wildSubstitutions: subs,
      wildExplanation: formatWildExplanation(subs),
    };
  }

  const topRank = groups[0][0];
  const topCount = groups[0][1] + wCount;
  const subs: WildSubstitution[] = wilds.map((w, i) => ({
    original: w,
    asRank: topRank,
    asSuit: SUITS[i % 4],
  }));

  if (topCount >= 4) {
    const kicker = groups[1]?.[0] ?? 0;
    return {
      category: 7,
      categoryName: "Four of a Kind",
      description: `Four of a Kind, ${formatRankWord(topRank)}s`,
      score: [7, topRank, kicker],
      bestFive: cards,
      wildSubstitutions: subs,
      wildExplanation: formatWildExplanation(subs),
    };
  }

  if (topCount === 3) {
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 3,
      categoryName: "Three of a Kind",
      description: `Three of a Kind, ${formatRankWord(topRank)}s`,
      score: [3, topRank, ...kickers],
      bestFive: cards,
      wildSubstitutions: subs,
      wildExplanation: formatWildExplanation(subs),
    };
  }

  if (topCount === 2 && groups[1]?.[1] === 2) {
    const p1 = Math.max(topRank, groups[1][0]) as Rank;
    const p2 = Math.min(topRank, groups[1][0]) as Rank;
    return {
      category: 2,
      categoryName: "Two Pair",
      description: `Two Pair, ${formatRankWord(p1)}s & ${formatRankWord(p2)}s`,
      score: [2, p1, p2],
      bestFive: cards,
      wildSubstitutions: subs,
      wildExplanation: formatWildExplanation(subs),
    };
  }

  if (topCount === 2) {
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 1,
      categoryName: "One Pair",
      description: `Pair of ${formatRankWord(topRank)}s`,
      score: [1, topRank, ...kickers],
      bestFive: cards,
      wildSubstitutions: subs,
      wildExplanation: formatWildExplanation(subs),
    };
  }

  const ranks = naturals.map((c) => c.rank);
  return {
    category: 0,
    categoryName: "High Card",
    description: `${formatRankWord(ranks[0])} High`,
    score: [0, ...ranks],
    bestFive: cards,
    wildSubstitutions: subs,
    wildExplanation: formatWildExplanation(subs),
  };
}

/**
 * Finds the lowest spade among a player's face-down (hole) cards.
 * 2♠ is lowest (rank 2), Ace of Spades is highest (rank 14).
 */
export function findLowestHoleSpade(cards: Card[]): Card | null {
  const holeSpades = cards.filter((c) => !c.faceUp && c.suit === "spades");
  if (holeSpades.length === 0) return null;
  return holeSpades.reduce((low, curr) => (curr.rank < low.rank ? curr : low));
}

export interface CrossLineEvaluation {
  vertical: EvaluatedHand;
  horizontal: EvaluatedHand;
  bestLine: "vertical" | "horizontal";
}

export function getCrossLineCards(
  communityCards: Card[],
  line: "vertical" | "horizontal",
): Card[] {
  const positions: CrossPosition[] =
    line === "vertical" ? ["north", "center", "south"] : ["west", "center", "east"];
  return communityCards.filter(
    (c) => c.position && positions.includes(c.position) && c.faceUp,
  );
}

export function evaluateCrossLines(
  holeCards: Card[],
  communityCards: Card[],
  wildRanks: Rank[] = [],
): CrossLineEvaluation {
  const verticalBoard = getCrossLineCards(communityCards, "vertical");
  const horizontalBoard = getCrossLineCards(communityCards, "horizontal");
  const vertical = evaluateBestHand([...holeCards, ...verticalBoard], wildRanks);
  const horizontal = evaluateBestHand([...holeCards, ...horizontalBoard], wildRanks);
  const bestLine = compareHands(vertical, horizontal) >= 0 ? "vertical" : "horizontal";
  return { vertical, horizontal, bestLine };
}
