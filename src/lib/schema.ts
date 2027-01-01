import { getSql } from "@/lib/db";

let schemaPromise: Promise<boolean> | null = null;

export async function ensurePokerSchema(): Promise<boolean> {
  const sql = getSql();
  if (!sql) return false;
  if (schemaPromise) return schemaPromise;

  schemaPromise = (async () => {
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS poker_profiles (
          user_id TEXT PRIMARY KEY,
          display_name TEXT NOT NULL,
          bankroll INTEGER NOT NULL DEFAULT 1000,
          highest_bankroll INTEGER NOT NULL DEFAULT 1000,
          hands_played INTEGER NOT NULL DEFAULT 0,
          hands_won INTEGER NOT NULL DEFAULT 0,
          biggest_pot_won INTEGER NOT NULL DEFAULT 0,
          variants_played JSONB NOT NULL DEFAULT '[]'::jsonb,
          variants_won JSONB NOT NULL DEFAULT '[]'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS poker_leaderboard (
          id SERIAL PRIMARY KEY,
          player_key TEXT NOT NULL,
          user_id TEXT,
          display_name TEXT NOT NULL,
          mode TEXT NOT NULL,
          date_key TEXT NOT NULL,
          score INTEGER NOT NULL DEFAULT 0,
          hands_won INTEGER NOT NULL DEFAULT 0,
          best_pot INTEGER NOT NULL DEFAULT 0,
          variants_mastered INTEGER NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (player_key, mode, date_key)
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_poker_leaderboard_query
        ON poker_leaderboard (mode, date_key, score DESC)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS poker_rooms (
          code TEXT PRIMARY KEY,
          host_player_key TEXT NOT NULL,
          host_name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'waiting',
          state_json JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      return true;
    } catch (err) {
      schemaPromise = null;
      console.error("Failed to initialize poker schema:", err);
      return false;
    }
  })();

  return schemaPromise;
}
