"use client";

import { BookOpen, Lock, Sparkles } from "lucide-react";
import type { VariantDefinition } from "@/lib/poker/types";
import { VARIANTS } from "@/lib/poker/variants";

interface VariantPickerProps {
  dealerName: string;
  isHumanDealer: boolean;
  wonVariants: string[];
  onPickVariant: (variantId: string) => void;
  onOpenRules: (variantId: string) => void;
}

export function VariantPicker({
  dealerName,
  isHumanDealer,
  wonVariants,
  onPickVariant,
  onOpenRules,
}: VariantPickerProps) {
  const playable = VARIANTS.filter((v) => v.status === "playable");
  const houseSlots = VARIANTS.filter((v) => v.status !== "playable");

  const renderPlayableCard = (v: VariantDefinition) => {
    const mastered = wonVariants.includes(v.id);
    return (
      <div
        key={v.id}
        className="group flex flex-col justify-between rounded-xl border border-emerald-700/60 bg-slate-900/90 p-3 transition-all hover:border-amber-400/80 hover:bg-slate-900"
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-extrabold text-white">{v.name}</h3>
            {mastered && (
              <span className="shrink-0 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                ★ Won
              </span>
            )}
          </div>
          <p className="mt-1 text-xs leading-snug text-slate-300">{v.tagline}</p>
          <div className="mt-2 flex flex-wrap gap-1 text-[10px] font-semibold">
            {v.wildCards.ranks.length > 0 && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
                Wild: {v.wildCards.ranks.join(" & ")}s
              </span>
            )}
            {v.splitPot.type === "lowest-spade-hole" && (
              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-200">
                ♠ Spade Split
              </span>
            )}
            {v.ghostSeat?.enabled && (
              <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-purple-200">
                Ghost Seat
              </span>
            )}
            {v.handRanking.minHandToWin && (
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-200">
                Trips to Win
              </span>
            )}
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            disabled={!isHumanDealer}
            onClick={() => onPickVariant(v.id)}
            aria-label={`Deal ${v.name}`}
            className="min-h-[44px] flex-1 rounded-lg bg-amber-400 px-3 py-2 text-xs font-extrabold text-slate-950 transition-transform hover:bg-amber-300 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {isHumanDealer ? "Pick & Deal" : "Dealer Picks"}
          </button>
          <button
            type="button"
            onClick={() => onOpenRules(v.id)}
            aria-label={`Read rules for ${v.name}`}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:border-amber-400 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <section
      aria-label="Dealer variant selection"
      className="flex flex-col gap-4 rounded-2xl border border-emerald-600/50 bg-slate-950/90 p-4 shadow-2xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-amber-300 uppercase">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Dealer&apos;s Choice · {dealerName}
          </p>
          <h2 className="text-lg font-extrabold text-white">
            {isHumanDealer
              ? "Pick the Variant for This Hand (1 Tap)"
              : `Waiting for ${dealerName} to choose the variant…`}
          </h2>
        </div>
        <span className="rounded-full border border-emerald-600/60 bg-emerald-950 px-3 py-1 text-xs font-bold text-emerald-200">
          {playable.length} Playable{houseSlots.length > 0 ? ` · ${houseSlots.length} House Slots` : " Variants"}
        </span>
      </div>

      {/* Playable Variants */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {playable.map(renderPlayableCard)}
      </div>

      {/* Unconfigured House Slots (if any remain) */}
      {houseSlots.length > 0 && (
        <div className="mt-1 border-t border-slate-800 pt-3">
          <p className="mb-2 text-xs font-bold tracking-wider text-slate-400 uppercase">
            House Variant Slots (Unavailable Until Rules Land)
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {houseSlots.map((slot) => (
              <div
                key={slot.id}
                aria-disabled="true"
                className="flex flex-col justify-between rounded-xl border border-dashed border-slate-700 bg-slate-900/50 p-3 opacity-75"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-300">{slot.name}</h3>
                    <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                  </div>
                  <p className="mt-1 inline-block rounded bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-amber-300/90">
                    rules not set yet
                  </p>
                </div>
                <button
                  type="button"
                  disabled
                  aria-label={`${slot.name} — rules not set yet, unavailable`}
                  className="mt-3 min-h-[40px] w-full cursor-not-allowed rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-bold text-slate-500"
                >
                  Unavailable — rules not set yet
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
