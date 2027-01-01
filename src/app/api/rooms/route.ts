import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth/server";
import { sanitizeDisplayName } from "@/lib/date-key";
import { getSql } from "@/lib/db";
import { DEFAULT_ANTE, STARTING_STACK } from "@/lib/poker/engine";
import type { TableState } from "@/lib/poker/types";
import { PLAYABLE_VARIANTS } from "@/lib/poker/variants";
import { ensurePokerSchema } from "@/lib/schema";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateInviteCode(): string {
  const bytes = randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export async function POST(req: NextRequest) {
  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      {
        error:
          "Private online rooms require DATABASE_URL to be configured on the server.",
        configured: false,
      },
      { status: 503 },
    );
  }

  await ensurePokerSchema();
  const session = await getServerSession();
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const guestId = typeof body?.guestId === "string" ? body.guestId.trim() : "";
  const playerKey = session
    ? session.user.id
    : guestId.length >= 6 && guestId.length <= 64
      ? `guest:${guestId}`
      : null;

  if (!playerKey) {
    return NextResponse.json({ error: "Missing player identity." }, { status: 400 });
  }

  const displayName =
    sanitizeDisplayName(body?.displayName) ??
    sanitizeDisplayName(session?.user.name) ??
    "Host";

  const code = generateInviteCode();

  // Human-only table: starts with just the host seat; up to 8 human seats can join.
  const initialState: TableState = {
    handNumber: 1,
    stage: "variant-pick",
    variantId: PLAYABLE_VARIANTS[0].id,
    dealerIndex: 0,
    ante: DEFAULT_ANTE,
    carriedOverPot: 0,
    pot: 0,
    sidePots: [],
    deck: [],
    communityCards: [],
    seats: [
      {
        id: playerKey,
        seatIndex: 0,
        name: displayName,
        isHuman: true,
        isCpu: false,
        chips: STARTING_STACK,
        cards: [],
        folded: false,
        allIn: false,
        sittingOut: false,
        satOutByGhost: false,
        currentBet: 0,
        totalContribution: 0,
        hasActedThisRound: false,
      },
    ],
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
    pendingDrawSelection: [],
    turnDeadlineMs: null,
    showdown: null,
    announcements: [
      {
        id: `room-open-${Date.now()}`,
        text: `Private human-only room ${code} created by ${displayName}. Share the invite code to seat friends (no CPUs).`,
        priority: "polite",
        timestamp: Date.now(),
      },
    ],
    actionLog: [`Room ${code} opened (human-only).`],
  };

  await sql`
    INSERT INTO poker_rooms (code, host_player_key, host_name, status, state_json, updated_at)
    VALUES (${code}, ${playerKey}, ${displayName}, 'waiting', ${JSON.stringify(initialState)}::jsonb, NOW())
  `;

  return NextResponse.json({
    code,
    hostName: displayName,
    status: "waiting",
  });
}
