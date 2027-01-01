import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth/server";
import { sanitizeDisplayName } from "@/lib/date-key";
import { getSql } from "@/lib/db";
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
  selectDealerVariant,
  STARTING_STACK,
  startNextHand,
  type BetAction,
} from "@/lib/poker/engine";
import type { Card, CrossPosition, TableState } from "@/lib/poker/types";
import { isVariantPlayable } from "@/lib/poker/variants";
import { ensurePokerSchema } from "@/lib/schema";

const MAX_HUMAN_SEATS = 6;

function maskCard(card: Card, index: number): Card {
  return {
    id: `hidden-${index}-${card.position ?? "slot"}`,
    rank: 2,
    suit: "spades",
    faceUp: false,
    noPeek: true,
    position: card.position,
  };
}

/**
 * Redacts deck, opponents' hidden cards, face-down community cards,
 * unrevealed ghost cards, and owner's noPeek cards before sending over the wire.
 */
function maskStateForPlayer(state: TableState, viewerKey: string | null): TableState {
  const isShowdown = state.stage === "showdown";
  return {
    ...state,
    deck: [], // Never expose undealt deck to clients
    communityCards: state.communityCards.map((c, idx) =>
      c.faceUp || isShowdown ? c : maskCard(c, idx),
    ),
    ghostSeat: state.ghostSeat
      ? {
          ...state.ghostSeat,
          cards: state.ghostSeat.cards.map((c, idx) =>
            c.faceUp || state.ghostSeat!.revealed ? c : maskCard(c, idx),
          ),
        }
      : null,
    purchaseMarket: state.purchaseMarket
      ? {
          ...state.purchaseMarket,
          slots: state.purchaseMarket.slots.map((sl, idx) =>
            sl.faceUp ? sl : { ...sl, card: maskCard(sl.card, idx) },
          ),
        }
      : null,
    hereYouGo: state.hereYouGo
      ? {
          ...state.hereYouGo,
          drawnCard:
            state.hereYouGo.drawnCard &&
            viewerKey !== null &&
            state.seats[state.hereYouGo.pickerSeatIndex]?.id === viewerKey
              ? state.hereYouGo.drawnCard
              : state.hereYouGo.drawnCard
                ? maskCard(state.hereYouGo.drawnCard, 99)
                : null,
        }
      : null,
    passCards: state.passCards
      ? {
          ...state.passCards,
          selections:
            viewerKey !== null && state.passCards.selections[viewerKey]
              ? { [viewerKey]: state.passCards.selections[viewerKey] }
              : {},
        }
      : null,
    seats: state.seats.map((seat) => {
      const isViewer = viewerKey !== null && seat.id === viewerKey;
      return {
        ...seat,
        isHuman: isViewer,
        cards: seat.cards.map((c, idx) => {
          if (c.faceUp) return c;
          if (isShowdown && !seat.folded) return c;
          if (isViewer && !c.noPeek) return c;
          return maskCard(c, idx);
        }),
      };
    }),
  };
}

async function resolvePlayerKey(
  req: NextRequest,
  bodyGuestId?: string,
): Promise<{ key: string | null; defaultName: string }> {
  const session = await getServerSession();
  if (session) {
    return { key: session.user.id, defaultName: session.user.name || "Player" };
  }
  const qGuest = bodyGuestId ?? req.nextUrl.searchParams.get("guestId") ?? "";
  const trimmed = qGuest.trim();
  if (trimmed.length >= 6 && trimmed.length <= 64) {
    return { key: `guest:${trimmed}`, defaultName: "Guest" };
  }
  return { key: null, defaultName: "Guest" };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const { code: rawCode } = await context.params;
  const code = rawCode.trim().toUpperCase();
  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured.", configured: false },
      { status: 503 },
    );
  }
  await ensurePokerSchema();
  const { key } = await resolvePlayerKey(req);

  const rows = await sql`
    SELECT code, host_player_key, host_name, status, state_json, updated_at
    FROM poker_rooms
    WHERE code = ${code}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) {
    return NextResponse.json({ error: "Room not found." }, { status: 404 });
  }

  const state = row.state_json as TableState;
  return NextResponse.json({
    code: row.code,
    hostPlayerKey: row.host_player_key,
    hostName: row.host_name,
    status: row.status,
    updatedAt: row.updated_at,
    viewerKey: key,
    state: maskStateForPlayer(state, key),
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const { code: rawCode } = await context.params;
  const code = rawCode.trim().toUpperCase();
  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured.", configured: false },
      { status: 503 },
    );
  }
  await ensurePokerSchema();

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== "string") {
    return NextResponse.json({ error: "Missing action." }, { status: 400 });
  }

  // Strictly enforce human-only online rooms
  if (body.action === "add-cpu" || body.isCpu === true) {
    return NextResponse.json(
      { error: "Private online rooms are human-only. CPU seats cannot be added." },
      { status: 400 },
    );
  }

  const { key, defaultName } = await resolvePlayerKey(
    req,
    typeof body.guestId === "string" ? body.guestId : undefined,
  );
  if (!key) {
    return NextResponse.json({ error: "Missing player identity." }, { status: 400 });
  }

  const rows = await sql`
    SELECT code, host_player_key, host_name, status, state_json
    FROM poker_rooms
    WHERE code = ${code}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) {
    return NextResponse.json({ error: "Room not found." }, { status: 404 });
  }

  let state = row.state_json as TableState;
  let status = String(row.status);
  let hostName = String(row.host_name);
  const seatIndex = state.seats.findIndex((s) => s.id === key);

  if (body.action === "join") {
    const requestedName = sanitizeDisplayName(body.displayName);
    if (seatIndex === -1) {
      if (state.seats.length >= MAX_HUMAN_SEATS) {
        return NextResponse.json({ error: "Room is full (6 human seats max)." }, { status: 400 });
      }
      const displayName = requestedName ?? defaultName;
      const newSeat = {
        id: key,
        seatIndex: state.seats.length,
        name: displayName,
        isHuman: true,
        isCpu: false,
        chips: STARTING_STACK,
        cards: [],
        folded: status === "playing",
        allIn: false,
        sittingOut: status === "playing",
        satOutByGhost: false,
        currentBet: 0,
        totalContribution: 0,
        hasActedThisRound: false,
      };
      const joinText = `${displayName} joined the private table.`;
      state = {
        ...state,
        seats: [...state.seats, newSeat],
        announcements: [
          ...state.announcements.slice(-14),
          {
            id: `join-${Date.now()}`,
            text: joinText,
            priority: "polite",
            timestamp: Date.now(),
          },
        ],
        actionLog: [...(state.actionLog ?? []).slice(-119), joinText],
      };
    } else if (requestedName && state.seats[seatIndex].name !== requestedName) {
      const oldName = state.seats[seatIndex].name;
      const renameText = `${oldName} changed their name to ${requestedName}.`;
      state = {
        ...state,
        seats: state.seats.map((s, idx) =>
          idx === seatIndex ? { ...s, name: requestedName } : s,
        ),
        announcements: [
          ...state.announcements.slice(-14),
          {
            id: `rename-${Date.now()}`,
            text: renameText,
            priority: "polite",
            timestamp: Date.now(),
          },
        ],
        actionLog: [...(state.actionLog ?? []).slice(-119), renameText],
      };
      if (String(row.host_player_key) === key) {
        hostName = requestedName;
      }
    }
  } else if (body.action === "rename") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const newName = sanitizeDisplayName(body.displayName);
    if (!newName) {
      return NextResponse.json(
        { error: "Enter a valid display name (1–24 characters)." },
        { status: 400 },
      );
    }
    const oldName = state.seats[seatIndex].name;
    if (oldName !== newName) {
      const renameText = `${oldName} changed their name to ${newName}.`;
      state = {
        ...state,
        seats: state.seats.map((s, idx) => (idx === seatIndex ? { ...s, name: newName } : s)),
        announcements: [
          ...state.announcements.slice(-14),
          {
            id: `rename-${Date.now()}`,
            text: renameText,
            priority: "polite",
            timestamp: Date.now(),
          },
        ],
        actionLog: [...(state.actionLog ?? []).slice(-119), renameText],
      };
      if (String(row.host_player_key) === key) {
        hostName = newName;
      }
    }
  } else if (body.action === "select-variant") {
    if (seatIndex !== state.dealerIndex) {
      return NextResponse.json({ error: "Only the current dealer can choose the variant." }, { status: 403 });
    }
    const variantId = typeof body.variantId === "string" ? body.variantId : "";
    if (!isVariantPlayable(variantId)) {
      return NextResponse.json(
        { error: "That house variant does not have completed rules yet." },
        { status: 400 },
      );
    }
    if (state.seats.length < 2) {
      return NextResponse.json(
        { error: "Wait for at least 2 human players before dealing." },
        { status: 400 },
      );
    }
    state = selectDealerVariant(state, variantId);
    status = "playing";
  } else if (body.action === "collect-antes") {
    if (state.stage !== "ante-banner") {
      return NextResponse.json({ error: "Not ready to collect antes." }, { status: 400 });
    }
    state = collectAntesAndDeal(state);
    status = "playing";
  } else if (body.action === "bet") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const betAction = body.betAction as BetAction;
    state = applyBetAction(state, seatIndex, betAction);
  } else if (body.action === "draw") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const discards = Array.isArray(body.discardCardIds)
      ? body.discardCardIds.filter((x): x is string => typeof x === "string")
      : [];
    state = applyDrawAction(state, seatIndex, discards);
  } else if (body.action === "pass-cards") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const cardIds = Array.isArray(body.cardIds)
      ? body.cardIds.filter((x): x is string => typeof x === "string")
      : [];
    state = applyPassCardsAction(state, seatIndex, cardIds);
  } else if (body.action === "choose-flip") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const cardId = typeof body.cardId === "string" ? body.cardId : "";
    state = applyChooseFlipAction(state, seatIndex, cardId);
  } else if (body.action === "flip-to-beat") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const cardId = typeof body.cardId === "string" ? body.cardId : undefined;
    state = applyFlipToBeatAction(state, seatIndex, cardId);
  } else if (body.action === "paid-extra") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    state = applyPaidExtraAction(state, seatIndex, Boolean(body.accept));
  } else if (body.action === "card-offer") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const decision = body.decision === "take" ? "take" : "decline";
    state = applyCardOfferAction(state, seatIndex, decision);
  } else if (body.action === "card-offer-bet") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    if (body.betChoice === "pass") {
      state = applyCardOfferRecipientBet(state, seatIndex, { type: "pass" });
    } else if (body.betChoice === "all-in") {
      state = applyCardOfferRecipientBet(state, seatIndex, { type: "all-in" });
    } else if (body.betChoice === "bet" && typeof body.amount === "number") {
      state = applyCardOfferRecipientBet(state, seatIndex, { type: "bet", amount: body.amount });
    }
  } else if (body.action === "purchase-card") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const slotId = typeof body.slotId === "string" ? body.slotId : "";
    state = applyPurchaseCardAction(state, seatIndex, slotId);
  } else if (body.action === "here-you-go-decision") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    if (body.decision === "keep") {
      state = applyHereYouGoDecision(state, seatIndex, { type: "keep" });
    } else if (body.decision === "give" && typeof body.targetSeatIndex === "number") {
      state = applyHereYouGoDecision(state, seatIndex, {
        type: "give",
        targetSeatIndex: body.targetSeatIndex,
      });
    }
  } else if (body.action === "here-you-go-bet") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    if (body.betChoice === "pass") {
      state = applyHereYouGoRecipientBet(state, seatIndex, { type: "pass" });
    } else if (body.betChoice === "all-in") {
      state = applyHereYouGoRecipientBet(state, seatIndex, { type: "all-in" });
    } else if (body.betChoice === "bet" && typeof body.amount === "number") {
      state = applyHereYouGoRecipientBet(state, seatIndex, { type: "bet", amount: body.amount });
    }
  } else if (body.action === "choose-line") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const line = body.line === "horizontal" ? "horizontal" : "vertical";
    state = applyCrossLineChoice(state, seatIndex, line);
  } else if (body.action === "dealer-cross-flip") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    const validPositions: CrossPosition[] = ["center", "north", "east", "south", "west"];
    const pos = validPositions.find((p) => p === body.position);
    if (!pos) return NextResponse.json({ error: "Invalid cross position." }, { status: 400 });
    state = applyDealerCrossFlip(state, seatIndex, pos);
  } else if (body.action === "next-hand") {
    if (seatIndex === -1) return NextResponse.json({ error: "Not seated." }, { status: 403 });
    state = startNextHand(state);
  } else {
    return NextResponse.json({ error: "Unsupported room action." }, { status: 400 });
  }

  await sql`
    UPDATE poker_rooms
    SET status = ${status}, host_name = ${hostName}, state_json = ${JSON.stringify(state)}::jsonb, updated_at = NOW()
    WHERE code = ${code}
  `;

  return NextResponse.json({
    code,
    status,
    viewerKey: key,
    state: maskStateForPlayer(state, key),
  });
}
