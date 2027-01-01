import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import type { GameProgressReport } from "@/lib/hub-bridge";
import { ensurePokerSchema } from "@/lib/schema";

export async function GET(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { synced: false, reason: "unauthorized", reports: [] as GameProgressReport[] },
      { status: 401 },
    );
  }

  const rawDays = Number(req.nextUrl.searchParams.get("days") ?? 14);
  const days = Number.isFinite(rawDays) ? Math.min(60, Math.max(1, Math.floor(rawDays))) : 14;

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ synced: true, days, reports: [] as GameProgressReport[] });
  }

  await ensurePokerSchema();
  const userIds = getSessionUserIds(session);

  const rows = await sql`
    SELECT date_key, score, hands_won, updated_at
    FROM poker_leaderboard
    WHERE mode = 'daily'
      AND (user_id = ANY(${userIds}) OR player_key = ANY(${userIds}))
    ORDER BY date_key DESC
    LIMIT ${days}
  `;

  const reports: GameProgressReport[] = rows.map((r) => ({
    date: String(r.date_key),
    status: "solved",
    summaryNote: `Daily table bankroll $${Number(r.score).toLocaleString()}`,
    metrics: {
      score: Number(r.score),
      moves: Math.max(1, Number(r.hands_won)),
    },
    updatedAt: r.updated_at
      ? new Date(r.updated_at).toISOString()
      : new Date().toISOString(),
  }));

  return NextResponse.json({
    synced: true,
    days,
    reports,
  });
}
