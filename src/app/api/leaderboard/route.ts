import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { isValidLocalDateKey, sanitizeDisplayName } from "@/lib/date-key";
import { getSql } from "@/lib/db";
import { ensurePokerSchema } from "@/lib/schema";

export async function GET(req: NextRequest) {
  const modeParam = req.nextUrl.searchParams.get("mode") === "daily" ? "daily" : "all_time";
  const dateKeyParam = req.nextUrl.searchParams.get("dateKey")?.trim() ?? "";
  const dateKey =
    modeParam === "daily"
      ? isValidLocalDateKey(dateKeyParam)
        ? dateKeyParam
        : new Date().toISOString().slice(0, 10)
      : "all";

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      configured: false,
      mode: modeParam,
      dateKey,
      entries: [],
    });
  }

  await ensurePokerSchema();

  const rows = await sql`
    SELECT player_key, display_name, score, hands_won, best_pot, variants_mastered, updated_at
    FROM poker_leaderboard
    WHERE mode = ${modeParam} AND date_key = ${dateKey}
    ORDER BY score DESC, hands_won DESC, updated_at ASC
    LIMIT 25
  `;

  return NextResponse.json({
    configured: true,
    mode: modeParam,
    dateKey,
    entries: rows.map((r, idx) => ({
      rank: idx + 1,
      playerKey: r.player_key,
      displayName: r.display_name,
      score: Number(r.score),
      handsWon: Number(r.hands_won),
      bestPot: Number(r.best_pot),
      variantsMastered: Number(r.variants_mastered),
      updatedAt: r.updated_at,
    })),
  });
}

export async function POST(req: NextRequest) {
  const session = await getServerSession();
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const mode = body.mode === "daily" ? "daily" : "all_time";
  const rawDateKey = typeof body.dateKey === "string" ? body.dateKey.trim() : "";
  if (mode === "daily" && !isValidLocalDateKey(rawDateKey)) {
    return NextResponse.json(
      { error: "Invalid local dateKey (must be YYYY-MM-DD within ±1 day of UTC)." },
      { status: 400 },
    );
  }
  const dateKey = mode === "daily" ? rawDateKey : "all";

  const score =
    typeof body.score === "number" && Number.isFinite(body.score)
      ? Math.max(0, Math.min(10_000_000, Math.floor(body.score)))
      : null;
  if (score === null) {
    return NextResponse.json({ error: "Valid numeric score is required." }, { status: 400 });
  }

  const handsWon =
    typeof body.handsWon === "number" && Number.isFinite(body.handsWon)
      ? Math.max(0, Math.floor(body.handsWon))
      : 0;
  const bestPot =
    typeof body.bestPot === "number" && Number.isFinite(body.bestPot)
      ? Math.max(0, Math.floor(body.bestPot))
      : 0;
  const variantsMastered =
    typeof body.variantsMastered === "number" && Number.isFinite(body.variantsMastered)
      ? Math.max(0, Math.min(15, Math.floor(body.variantsMastered)))
      : 0;

  const guestId = typeof body.guestId === "string" ? body.guestId.trim() : "";
  const playerKey = session
    ? session.user.id
    : guestId.length >= 6 && guestId.length <= 64
      ? `guest:${guestId}`
      : null;

  if (!playerKey) {
    return NextResponse.json({ error: "Missing player identity." }, { status: 400 });
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ saved: false, configured: false });
  }

  await ensurePokerSchema();

  // Resolve display name (respecting custom name for signed-in user across linked IDs)
  let displayName = sanitizeDisplayName(body.displayName);
  if (session) {
    const userIds = getSessionUserIds(session);
    const profRows = await sql`
      SELECT display_name FROM poker_profiles
      WHERE user_id = ANY(${userIds})
      ORDER BY updated_at DESC
      LIMIT 1
    `;
    const storedName = profRows[0]?.display_name;
    displayName =
      displayName ??
      (typeof storedName === "string" && storedName.trim() ? storedName.trim() : null) ??
      sanitizeDisplayName(session.user.name) ??
      "Player";
  } else {
    displayName = displayName ?? "Guest Player";
  }

  await sql`
    INSERT INTO poker_leaderboard (
      player_key, user_id, display_name, mode, date_key, score, hands_won, best_pot, variants_mastered, updated_at
    )
    VALUES (
      ${playerKey}, ${session ? session.user.id : null}, ${displayName}, ${mode}, ${dateKey},
      ${score}, ${handsWon}, ${bestPot}, ${variantsMastered}, NOW()
    )
    ON CONFLICT (player_key, mode, date_key)
    DO UPDATE SET
      display_name = EXCLUDED.display_name,
      score = GREATEST(poker_leaderboard.score, EXCLUDED.score),
      hands_won = GREATEST(poker_leaderboard.hands_won, EXCLUDED.hands_won),
      best_pot = GREATEST(poker_leaderboard.best_pot, EXCLUDED.best_pot),
      variants_mastered = GREATEST(poker_leaderboard.variants_mastered, EXCLUDED.variants_mastered),
      updated_at = NOW()
  `;

  return NextResponse.json({
    saved: true,
    configured: true,
    displayName,
    mode,
    dateKey,
    score,
  });
}
