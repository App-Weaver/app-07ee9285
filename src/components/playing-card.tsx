"use client";

import {
  formatCardAccessible,
  formatRank,
  formatSuitSymbol,
} from "@/lib/poker/evaluator";
import type { Card, Rank } from "@/lib/poker/types";

interface PlayingCardProps {
  card: Card;
  /** Whether the viewer is allowed to see this face-down card (e.g. own hole card) */
  canSeeFaceDown?: boolean;
  /** Highlight wild cards for the active variant */
  wildRanks?: Rank[];
  /** Selection state for Draw or Roll Your Own */
  selected?: boolean;
  selectable?: boolean;
  onClick?: () => void;
  size?: "xs" | "sm" | "md" | "lg";
  badgeText?: string;
}

export function PlayingCard({
  card,
  canSeeFaceDown = false,
  wildRanks = [],
  selected = false,
  selectable = false,
  onClick,
  size = "md",
  badgeText,
}: PlayingCardProps) {
  const isHidden = !card.faceUp && (!canSeeFaceDown || Boolean(card.noPeek));
  const isWild = !isHidden && wildRanks.includes(card.rank);
  const isRed = card.suit === "hearts" || card.suit === "diamonds";

  const sizeClasses =
    size === "xs"
      ? "h-11 w-8 text-[11px] rounded-md"
      : size === "sm"
        ? "h-14 w-10 text-xs rounded-lg"
        : size === "lg"
          ? "h-24 w-[4.4rem] text-base rounded-xl"
          : "h-20 w-14 text-sm rounded-xl";

  const accessibleLabel = isHidden
    ? card.noPeek
      ? "Face-down no-peek card (hidden)"
      : "Face-down card (hidden)"
    : `${formatCardAccessible(card)}${card.faceUp ? ", face up (public)" : ", face down (private)"}${isWild ? ", wild card" : ""}${selected ? ", selected" : ""}`;

  if (isHidden) {
    const content = (
      <div
        className={`card-deal-in relative flex flex-col items-center justify-center border border-amber-300/40 bg-gradient-to-br from-emerald-950 via-teal-950 to-slate-950 text-amber-200/80 shadow-md select-none ${sizeClasses} ${
          selectable
            ? "cursor-pointer ring-2 ring-amber-400/70 transition-transform hover:-translate-y-1 active:scale-95"
            : ""
        }`}
        aria-label={accessibleLabel}
      >
        <div className="pointer-events-none absolute inset-1 rounded-[inherit] border border-dashed border-amber-400/30" />
        <span className="font-mono text-[10px] font-bold tracking-wider uppercase opacity-80">
          {card.noPeek ? "BLIND" : "DOWN"}
        </span>
      </div>
    );

    if (selectable && onClick) {
      return (
        <button
          type="button"
          onClick={onClick}
          aria-label={accessibleLabel}
          className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          {content}
        </button>
      );
    }
    return content;
  }

  const cardInner = (
    <div
      className={`card-deal-in relative flex flex-col justify-between border bg-stone-50 p-1.5 shadow-md select-none ${sizeClasses} ${
        selected
          ? "-translate-y-2 border-amber-500 ring-2 ring-amber-400 shadow-amber-500/30"
          : isWild
            ? "border-amber-500 ring-1 ring-amber-400/80"
            : "border-stone-300"
      } ${
        selectable
          ? "cursor-pointer transition-transform duration-150 hover:-translate-y-1.5 active:scale-95"
          : ""
      }`}
    >
      {/* Top-left rank + suit symbol (never color-only!) */}
      <div
        className={`flex items-center justify-between leading-none font-bold ${
          isRed ? "text-rose-700" : "text-slate-900"
        }`}
      >
        <span>{formatRank(card.rank)}</span>
        <span aria-hidden="true">{formatSuitSymbol(card.suit)}</span>
      </div>

      {/* Center large suit glyph */}
      <div
        className={`flex flex-1 items-center justify-center leading-none ${
          size === "xs"
            ? "text-sm"
            : size === "sm"
              ? "text-lg"
              : size === "lg"
                ? "text-3xl"
                : "text-2xl"
        } ${isRed ? "text-rose-700" : "text-slate-900"}`}
        aria-hidden="true"
      >
        {formatSuitSymbol(card.suit)}
      </div>

      {/* Status pill: WILD, PUBLIC UP, or PRIVATE HOLE */}
      {(isWild || badgeText || (canSeeFaceDown && !card.faceUp)) && size !== "xs" && (
        <div className="flex justify-center">
          <span
            className={`rounded px-1 py-0.5 text-[8px] font-extrabold tracking-wide uppercase ${
              isWild
                ? "bg-amber-400 text-slate-950"
                : badgeText
                  ? "bg-emerald-800 text-emerald-50"
                  : "bg-slate-800 text-slate-100"
            }`}
          >
            {isWild ? "WILD" : badgeText ?? "HOLE"}
          </span>
        </div>
      )}
    </div>
  );

  if (selectable && onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={accessibleLabel}
        aria-pressed={selected}
        className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
      >
        {cardInner}
      </button>
    );
  }

  return (
    <div aria-label={accessibleLabel} role="img">
      {cardInner}
    </div>
  );
}
