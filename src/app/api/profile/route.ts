import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { sanitizeDisplayName } from "@/lib/date-key";
import { getSql } from "@/lib/db";
import { ensurePokerSchema } from "@/lib/schema";

export async function GET(req: NextRequest) {
  const session = await getServerSession();
  const guestId = req.nextUrl.searchParams.get("guestId")?.trim();
  const sql = getSql();

  if (!sql) {
    return NextResponse.json({
      configured: false,
      signedIn: Boolean(session),
      user: session
        ? { id: session.user.id, email: session.user.email, name: session.user.name }
        : null,
      profile: null,
    });
  }

  await ensurePokerSchema();

  if (session) {
    const userIds = getSessionUserIds(session);
    const rows = await sql`
      SELECT user_id, display_name, bankroll, highest_bankroll, hands_played, hands_won,
             biggest_pot_won, variants_played, variants_won, updated_at
      FROM poker_profiles
      WHERE user_id = ANY(${userIds})
      ORDER BY updated_at DESC
      LIMIT 1
    `;
    const row = rows[0];
    return NextResponse.json({
      configured: true,
      signedIn: true,
      user: {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
      },
      profile: row
        ? {
            displayName: row.display_name,
            bankroll: row.bankroll,
            highestBankroll: row.highest_bankroll,
            handsPlayed: row.hands_played,
            handsWon: row.hands_won,
            biggestPotWon: row.biggest_pot_won,
            variantsPlayed: row.variants_played ?? [],
            variantsWon: row.variants_won ?? [],
          }
        : {
            displayName: session.user.name || "Player",
            bankroll: 1000,
            highestBankroll: 1000,
            handsPlayed: 0,
            handsWon: 0,
            biggestPotWon: 0,
            variantsPlayed: [],
            variantsWon: [],
          },
    });
  }

  if (guestId && guestId.length >= 6 && guestId.length <= 64) {
    const key = `guest:${guestId}`;
    const rows = await sql`
      SELECT display_name, bankroll, highest_bankroll, hands_played, hands_won,
             biggest_pot_won, variants_played, variants_won
      FROM poker_profiles
      WHERE user_id = ${key}
      LIMIT 1
    `;
    const row = rows[0];
    return NextResponse.json({
      configured: true,
      signedIn: false,
      user: null,
      profile: row
        ? {
            displayName: row.display_name,
            bankroll: row.bankroll,
            highestBankroll: row.highest_bankroll,
            handsPlayed: row.hands_played,
            handsWon: row.hands_won,
            biggestPotWon: row.biggest_pot_won,
            variantsPlayed: row.variants_played ?? [],
            variantsWon: row.variants_won ?? [],
          }
        : null,
    });
  }

  return NextResponse.json({
    configured: true,
    signedIn: false,
    user: null,
    profile: null,
  });
}

export async function PUT(req: NextRequest) {
  const session = await getServerSession();
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const displayName = sanitizeDisplayName(body.displayName);
  if (!displayName) {
    return NextResponse.json(
      { error: "Display name must be 1 to 24 characters with no control characters." },
      { status: 400 },
    );
  }

  const guestId = typeof body.guestId === "string" ? body.guestId.trim() : "";
  const playerKey = session
    ? session.user.id
    : guestId.length >= 6 && guestId.length <= 64
      ? `guest:${guestId}`
      : null;

  if (!playerKey) {
    return NextResponse.json({ error: "Missing player identity" }, { status: 400 });
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      saved: true,
      persistedToDb: false,
      displayName,
    });
  }

  await ensurePokerSchema();

  const bankroll =
    typeof body.bankroll === "number" && Number.isFinite(body.bankroll)
      ? Math.max(0, Math.min(10_000_000, Math.floor(body.bankroll)))
      : 1000;
  const highestBankroll =
    typeof body.highestBankroll === "number" && Number.isFinite(body.highestBankroll)
      ? Math.max(bankroll, Math.min(10_000_000, Math.floor(body.highestBankroll)))
      : bankroll;
  const handsPlayed =
    typeof body.handsPlayed === "number" && Number.isFinite(body.handsPlayed)
      ? Math.max(0, Math.floor(body.handsPlayed))
      : 0;
  const handsWon =
    typeof body.handsWon === "number" && Number.isFinite(body.handsWon)
      ? Math.max(0, Math.floor(body.handsWon))
      : 0;
  const biggestPotWon =
    typeof body.biggestPotWon === "number" && Number.isFinite(body.biggestPotWon)
      ? Math.max(0, Math.floor(body.biggestPotWon))
      : 0;
  const variantsPlayed = Array.isArray(body.variantsPlayed)
    ? body.variantsPlayed.filter((v): v is string => typeof v === "string").slice(0, 30)
    : [];
  const variantsWon = Array.isArray(body.variantsWon)
    ? body.variantsWon.filter((v): v is string => typeof v === "string").slice(0, 30)
    : [];

  await sql`
    INSERT INTO poker_profiles (
      user_id, display_name, bankroll, highest_bankroll, hands_played, hands_won,
      biggest_pot_won, variants_played, variants_won, updated_at
    )
    VALUES (
      ${playerKey}, ${displayName}, ${bankroll}, ${highestBankroll}, ${handsPlayed},
      ${handsWon}, ${biggestPotWon}, ${JSON.stringify(variantsPlayed)}::jsonb,
      ${JSON.stringify(variantsWon)}::jsonb, NOW()
    )
    ON CONFLICT (user_id)
    DO UPDATE SET
      display_name = EXCLUDED.display_name,
      bankroll = EXCLUDED.bankroll,
      highest_bankroll = GREATEST(poker_profiles.highest_bankroll, EXCLUDED.highest_bankroll),
      hands_played = GREATEST(poker_profiles.hands_played, EXCLUDED.hands_played),
      hands_won = GREATEST(poker_profiles.hands_won, EXCLUDED.hands_won),
      biggest_pot_won = GREATEST(poker_profiles.biggest_pot_won, EXCLUDED.biggest_pot_won),
      variants_played = EXCLUDED.variants_played,
      variants_won = EXCLUDED.variants_won,
      updated_at = NOW()
  `;

  // Reflect display name update immediately on leaderboard entries
  if (session) {
    const userIds = getSessionUserIds(session);
    await sql`
      UPDATE poker_leaderboard
      SET display_name = ${displayName}, updated_at = NOW()
      WHERE user_id = ANY(${userIds}) OR player_key = ANY(${userIds})
    `;
  } else {
    await sql`
      UPDATE poker_leaderboard
      SET display_name = ${displayName}, updated_at = NOW()
      WHERE player_key = ${playerKey}
    `;
  }

  return NextResponse.json({
    saved: true,
    persistedToDb: true,
    displayName,
  });
}
