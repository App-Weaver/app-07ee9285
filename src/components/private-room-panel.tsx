"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, LogOut, Pencil, Plus, Users, X } from "lucide-react";
import type { BetAction } from "@/lib/poker/engine";
import type { MetaProgress, TableState } from "@/lib/poker/types";
import { PokerTable } from "./poker-table";

interface PrivateRoomPanelProps {
  displayName: string;
  guestId: string;
  meta: MetaProgress;
  onDisplayNameChange?: (name: string) => void;
  onOpenRules: (variantId: string) => void;
}

export function PrivateRoomPanel({
  displayName,
  guestId,
  meta,
  onDisplayNameChange,
  onOpenRules,
}: PrivateRoomPanelProps) {
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [joinInput, setJoinInput] = useState("");
  const [playerNameInput, setPlayerNameInput] = useState(displayName);
  const [editingRoomName, setEditingRoomName] = useState(false);
  const [roomNameDraft, setRoomNameDraft] = useState(displayName);
  const [roomState, setRoomState] = useState<TableState | null>(null);
  const [viewerKey, setViewerKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const pollRoom = useCallback(
    async (code: string) => {
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(code)}?guestId=${encodeURIComponent(guestId)}`,
          { cache: "no-store" },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          state: TableState;
          viewerKey: string | null;
        };
        setRoomState(data.state);
        setViewerKey(data.viewerKey);
      } catch {
        // Ignore transient poll errors
      }
    },
    [guestId],
  );

  useEffect(() => {
    if (!roomCode) return;
    const immediate = window.setTimeout(() => {
      void pollRoom(roomCode);
    }, 0);
    const id = window.setInterval(() => {
      void pollRoom(roomCode);
    }, 1800);
    return () => {
      window.clearTimeout(immediate);
      window.clearInterval(id);
    };
  }, [roomCode, pollRoom]);

  async function sendRoomAction(
    code: string,
    payload: Record<string, unknown>,
    overrideName?: string,
  ): Promise<boolean> {
    setError(null);
    const activeName = (overrideName ?? playerNameInput).trim() || displayName;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, guestId, displayName: activeName }),
      });
      const data = (await res.json()) as {
        error?: string;
        state?: TableState;
        viewerKey?: string | null;
      };
      if (!res.ok) {
        setError(data.error ?? "Action failed.");
        return false;
      }
      if (data.state) setRoomState(data.state);
      if (data.viewerKey !== undefined) setViewerKey(data.viewerKey);
      return true;
    } catch {
      setError("Network error communicating with private room.");
      return false;
    }
  }

  async function handleCreateRoom() {
    const cleanedName = playerNameInput.trim();
    if (!cleanedName) {
      setError("Enter your display name before creating a room.");
      return;
    }
    onDisplayNameChange?.(cleanedName);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guestId, displayName: cleanedName }),
      });
      const data = (await res.json()) as { code?: string; error?: string };
      if (!res.ok || !data.code) {
        setError(data.error ?? "Could not create room.");
        return;
      }
      setRoomNameDraft(cleanedName);
      setRoomCode(data.code);
      await pollRoom(data.code);
    } catch {
      setError("Network error creating private room.");
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinRoom(e: React.FormEvent) {
    e.preventDefault();
    const cleanedName = playerNameInput.trim();
    if (!cleanedName) {
      setError("Enter your display name before joining a room.");
      return;
    }
    const cleaned = joinInput.trim().toUpperCase();
    if (cleaned.length < 4) {
      setError("Enter a valid 6-character invite code.");
      return;
    }
    onDisplayNameChange?.(cleanedName);
    setBusy(true);
    setError(null);
    try {
      const ok = await sendRoomAction(cleaned, { action: "join" }, cleanedName);
      if (ok) {
        setRoomNameDraft(cleanedName);
        setRoomCode(cleaned);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRoomName(e: React.FormEvent) {
    e.preventDefault();
    if (!roomCode) return;
    const cleanedName = roomNameDraft.trim();
    if (!cleanedName) {
      setError("Enter a valid display name (1–24 characters).");
      return;
    }
    setBusy(true);
    try {
      const ok = await sendRoomAction(roomCode, { action: "rename" }, cleanedName);
      if (ok) {
        setPlayerNameInput(cleanedName);
        setRoomNameDraft(cleanedName);
        onDisplayNameChange?.(cleanedName);
        setEditingRoomName(false);
      }
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  }

  if (!roomCode || !roomState) {
    return (
      <section
        aria-label="Private human-only poker rooms"
        className="flex flex-col gap-4 rounded-2xl border border-emerald-700/50 bg-slate-950/90 p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
              <Users className="h-5 w-5 text-amber-400" aria-hidden="true" />
              Private Rooms (Human-Only)
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              Host a private invite-code table for up to 6 players. Online rooms are strictly
              human-only—no CPU seats can be added.
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-sky-400/50 bg-sky-950 px-2.5 py-1 text-[10px] font-extrabold text-sky-200 uppercase">
            0 CPUs Allowed
          </span>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-rose-500/50 bg-rose-950/60 px-3.5 py-2.5 text-xs font-semibold text-rose-200"
          >
            {error}
          </p>
        )}

        <div className="rounded-xl border border-emerald-700/40 bg-slate-900/80 p-3.5">
          <label
            htmlFor="online-display-name"
            className="block text-xs font-extrabold tracking-wide text-emerald-200 uppercase"
          >
            Your Display Name
          </label>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Choose the name other players see at the table. You can also edit it anytime inside the
            room.
          </p>
          <input
            id="online-display-name"
            type="text"
            maxLength={24}
            value={playerNameInput}
            onChange={(e) => setPlayerNameInput(e.target.value)}
            placeholder="Enter your name"
            className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm font-bold text-white focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/50 sm:max-w-xs"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
            <div>
              <h3 className="text-sm font-extrabold text-amber-300">Host a New Table</h3>
              <p className="mt-1 text-xs text-slate-300">
                Generates a 6-character invite code. You start as Dealer and pick the first variant
                once a friend joins.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateRoom()}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-black text-slate-950 hover:bg-amber-300 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {busy ? "Creating…" : "Create Private Room"}
            </button>
          </div>

          <form
            onSubmit={(e) => void handleJoinRoom(e)}
            className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
          >
            <div>
              <h3 className="text-sm font-extrabold text-emerald-300">Join by Invite Code</h3>
              <p className="mt-1 text-xs text-slate-300">
                Enter your host&apos;s 6-character code to take an open human seat.
              </p>
              <input
                type="text"
                maxLength={8}
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                placeholder="e.g. H7K2QP"
                aria-label="Private room invite code"
                className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 font-mono text-sm font-bold tracking-widest text-white uppercase focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[48px] rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Join Table
            </button>
          </form>
        </div>
      </section>
    );
  }

  const humanSeatIndex = Math.max(
    0,
    roomState.seats.findIndex((s) => s.id === viewerKey),
  );
  const mySeatName = roomState.seats[humanSeatIndex]?.name ?? playerNameInput;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-500/40 bg-slate-950/90 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-slate-300">Invite Code:</span>
          <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-sm font-black tracking-widest text-amber-300">
            {roomCode}
          </span>
          <button
            type="button"
            onClick={() => void copyCode()}
            className="flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy
              </>
            )}
          </button>
          <span className="text-slate-400">
            {roomState.seats.length}/6 humans seated (no CPUs)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {editingRoomName ? (
            <form
              onSubmit={(e) => void handleSaveRoomName(e)}
              className="flex flex-wrap items-center gap-1.5"
            >
              <input
                type="text"
                maxLength={24}
                value={roomNameDraft}
                onChange={(e) => setRoomNameDraft(e.target.value)}
                aria-label="Edit your display name in this room"
                autoFocus
                className="min-h-[36px] w-36 rounded-lg border border-amber-400 bg-slate-900 px-2.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              />
              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[36px] items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Save
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingRoomName(false);
                  setRoomNameDraft(mySeatName);
                }}
                aria-label="Cancel editing name"
                className="flex min-h-[36px] items-center rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-bold text-slate-300 hover:border-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setRoomNameDraft(mySeatName);
                setEditingRoomName(true);
              }}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/60 px-3 py-1 text-xs font-bold text-emerald-100 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <Pencil className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              <span>{mySeatName}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setEditingRoomName(false);
              setRoomCode(null);
              setRoomState(null);
            }}
            className="flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-1 text-xs font-bold text-rose-200 hover:bg-rose-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Leave Room
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-500/50 bg-rose-950/60 px-3.5 py-2 text-xs font-semibold text-rose-200"
        >
          {error}
        </p>
      )}

      <PokerTable
        state={roomState}
        humanSeatIndex={humanSeatIndex}
        meta={meta}
        isPrivateRoom
        roomCode={roomCode}
        shakeTrigger={0}
        onSelectVariant={(variantId) =>
          void sendRoomAction(roomCode, { action: "select-variant", variantId })
        }
        onCollectAntes={() => void sendRoomAction(roomCode, { action: "collect-antes" })}
        onBet={(betAction: BetAction) =>
          void sendRoomAction(roomCode, { action: "bet", betAction })
        }
        onDraw={(discardCardIds) =>
          void sendRoomAction(roomCode, { action: "draw", discardCardIds })
        }
        onPassCards={(cardIds) =>
          void sendRoomAction(roomCode, { action: "pass-cards", cardIds })
        }
        onChooseFlip={(cardId) =>
          void sendRoomAction(roomCode, { action: "choose-flip", cardId })
        }
        onFlipToBeat={(cardId) =>
          void sendRoomAction(roomCode, { action: "flip-to-beat", cardId })
        }
        onPaidExtra={(accept) =>
          void sendRoomAction(roomCode, { action: "paid-extra", accept })
        }
        onCardOffer={(decision) =>
          void sendRoomAction(roomCode, { action: "card-offer", decision })
        }
        onCardOfferBet={(action) =>
          void sendRoomAction(roomCode, {
            action: "card-offer-bet",
            betChoice: action.type,
            amount: action.type === "bet" ? action.amount : undefined,
          })
        }
        onPurchaseCard={(slotId) =>
          void sendRoomAction(roomCode, { action: "purchase-card", slotId })
        }
        onHereYouGoDecision={(decision) =>
          void sendRoomAction(
            roomCode,
            decision.type === "keep"
              ? { action: "here-you-go-decision", decision: "keep" }
              : {
                  action: "here-you-go-decision",
                  decision: "give",
                  targetSeatIndex: decision.targetSeatIndex,
                },
          )
        }
        onHereYouGoBet={(action) =>
          void sendRoomAction(
            roomCode,
            action.type === "bet"
              ? { action: "here-you-go-bet", betChoice: "bet", amount: action.amount }
              : { action: "here-you-go-bet", betChoice: action.type },
          )
        }
        onCrossLineChoice={(line) =>
          void sendRoomAction(roomCode, { action: "choose-line", line })
        }
        onDealerCrossFlip={(position) =>
          void sendRoomAction(roomCode, { action: "dealer-cross-flip", position })
        }
        onNextHand={() => void sendRoomAction(roomCode, { action: "next-hand" })}
        onOpenRules={onOpenRules}
      />
    </div>
  );
}
