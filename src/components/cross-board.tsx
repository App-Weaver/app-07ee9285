"use client";

import { useState } from "react";
import { formatCrossPositionName, getNextCrossFlipPosition } from "@/lib/poker/engine";
import { evaluateCrossLines } from "@/lib/poker/evaluator";
import type { Card, CrossPosition, TableState } from "@/lib/poker/types";
import { PlayingCard } from "./playing-card";

interface CrossBoardProps {
  state: TableState;
  humanCards: Card[];
  isChoosingLine: boolean;
  isDealerChoosingFlip?: boolean;
  onFlipCrossCard?: (position: CrossPosition) => void;
  onConfirmLine?: (line: "vertical" | "horizontal") => void;
}

export function CrossBoard({
  state,
  humanCards,
  isChoosingLine,
  isDealerChoosingFlip = false,
  onFlipCrossCard,
  onConfirmLine,
}: CrossBoardProps) {
  const byPos = new Map<CrossPosition, Card>();
  for (const c of state.communityCards) {
    if (c.position) byPos.set(c.position, c);
  }

  const nextToFlip = getNextCrossFlipPosition(state);
  const faceDownPositions = (["north", "west", "center", "east", "south"] as CrossPosition[]).filter(
    (pos) => {
      const c = byPos.get(pos);
      return c && !c.faceUp;
    },
  );

  const crossEval =
    isChoosingLine && humanCards.length > 0
      ? evaluateCrossLines(humanCards, state.communityCards)
      : null;

  const [selectedLine, setSelectedLine] = useState<"vertical" | "horizontal">(
    crossEval?.bestLine ?? "vertical",
  );

  const activeLine = isChoosingLine ? selectedLine : null;

  const renderSlot = (pos: CrossPosition, label: string) => {
    const card = byPos.get(pos);
    const isNext = nextToFlip === pos;
    const canFlipThis = Boolean(isDealerChoosingFlip && onFlipCrossCard && card && !card.faceUp);
    const inVertical = pos === "north" || pos === "center" || pos === "south";
    const inHorizontal = pos === "west" || pos === "center" || pos === "east";
    const highlighted =
      (activeLine === "vertical" && inVertical) ||
      (activeLine === "horizontal" && inHorizontal);

    const slotContent = (
      <>
        <span className="text-[10px] font-bold tracking-wider text-emerald-100/90 uppercase">
          {label}
          {isNext ? " · NEXT" : ""}
        </span>
        {card ? (
          <PlayingCard
            card={card}
            size="sm"
            badgeText={card.faceUp ? pos.slice(0, 1).toUpperCase() : undefined}
          />
        ) : null}
        {card && !card.faceUp && (
          <span
            className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
              canFlipThis
                ? "bg-amber-400 font-extrabold text-slate-950"
                : "bg-slate-900/90 text-amber-200"
            }`}
          >
            {canFlipThis ? "Tap to Flip" : "Face Down"}
          </span>
        )}
      </>
    );

    if (canFlipThis) {
      return (
        <button
          type="button"
          onClick={() => onFlipCrossCard?.(pos)}
          aria-label={`Flip ${formatCrossPositionName(pos)}`}
          className="flex min-h-[44px] flex-col items-center gap-1 rounded-xl bg-amber-400/15 p-1.5 ring-2 ring-amber-400 transition-all hover:scale-[1.03] hover:bg-amber-400/25 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {slotContent}
        </button>
      );
    }

    return (
      <div
        className={`flex flex-col items-center gap-1 rounded-xl p-1.5 transition-all ${
          highlighted
            ? "bg-amber-400/20 ring-2 ring-amber-400"
            : isNext
              ? "bg-emerald-800/70 ring-2 ring-amber-300/80 ring-dashed"
              : "bg-emerald-950/40"
        }`}
      >
        {slotContent}
      </div>
    );
  };

  return (
    <section
      aria-label="The Cross Game community board"
      className="flex flex-col items-center gap-2.5 rounded-2xl border border-emerald-600/40 bg-emerald-950/60 p-3 shadow-inner"
    >
      {/* Axis legend + Next to Flip + Remaining Face-Down Ends */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
        <span className="rounded-full border border-sky-400/50 bg-sky-950/80 px-2.5 py-0.5 font-semibold text-sky-200">
          ↕ Vertical Line: N · C · S
        </span>
        <span className="rounded-full border border-amber-400/50 bg-amber-950/80 px-2.5 py-0.5 font-semibold text-amber-200">
          ↔ Horizontal Line: W · C · E
        </span>
        {isDealerChoosingFlip ? (
          <span className="rounded-full border border-amber-300 bg-amber-400 px-2.5 py-0.5 font-extrabold text-slate-950">
            Dealer Flip: Tap Any Face-Down Card
          </span>
        ) : nextToFlip ? (
          <span className="rounded-full border border-amber-300 bg-amber-400 px-2.5 py-0.5 font-extrabold text-slate-950">
            Next to flip: {formatCrossPositionName(nextToFlip)}
          </span>
        ) : faceDownPositions.length > 0 ? (
          <span className="rounded-full border border-amber-400/50 bg-amber-950/70 px-2.5 py-0.5 font-semibold text-amber-200">
            Dealer chooses next card to flip
          </span>
        ) : (
          <span className="rounded-full border border-emerald-400/40 bg-emerald-900/70 px-2.5 py-0.5 font-semibold text-emerald-100">
            All Cross cards revealed
          </span>
        )}
      </div>

      {faceDownPositions.length > 0 && (
        <p className="text-[11px] text-emerald-200/80">
          Still face down:{" "}
          <strong className="text-amber-200">
            {faceDownPositions.map((p) => formatCrossPositionName(p)).join(", ")}
          </strong>
        </p>
      )}

      {/* 3x3 Cross Grid */}
      <div className="grid grid-cols-3 items-center justify-items-center gap-1.5 sm:gap-2">
        <div />
        {renderSlot("north", "North (V)")}
        <div />

        {renderSlot("west", "West (H)")}
        {renderSlot("center", "Center (V+H)")}
        {renderSlot("east", "East (H)")}

        <div />
        {renderSlot("south", "South (V)")}
        <div />
      </div>

      {/* Showdown Cross Line Picker */}
      {isChoosingLine && crossEval && onConfirmLine && (
        <div
          role="radiogroup"
          aria-label="Choose your Cross Game line for showdown"
          className="mt-1 flex w-full max-w-md flex-col gap-2 rounded-xl border border-amber-400/60 bg-slate-950/90 p-3"
        >
          <p className="text-center text-xs font-bold tracking-wide text-amber-300 uppercase">
            Showdown Line Choice — Best Line Pre-Selected
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              role="radio"
              aria-checked={selectedLine === "vertical"}
              onClick={() => setSelectedLine("vertical")}
              className={`min-h-[52px] rounded-xl border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                selectedLine === "vertical"
                  ? "border-amber-400 bg-amber-400/20 text-white"
                  : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500"
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span>↕ Vertical (N·C·S)</span>
                {crossEval.bestLine === "vertical" && (
                  <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] text-slate-950">
                    BEST
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-emerald-200">
                {crossEval.vertical.description}
              </p>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={selectedLine === "horizontal"}
              onClick={() => setSelectedLine("horizontal")}
              className={`min-h-[52px] rounded-xl border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                selectedLine === "horizontal"
                  ? "border-amber-400 bg-amber-400/20 text-white"
                  : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500"
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span>↔ Horizontal (W·C·E)</span>
                {crossEval.bestLine === "horizontal" && (
                  <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] text-slate-950">
                    BEST
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-emerald-200">
                {crossEval.horizontal.description}
              </p>
            </button>
          </div>
          <button
            type="button"
            onClick={() => onConfirmLine(selectedLine)}
            className="min-h-[44px] w-full rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-slate-950 shadow-md transition-transform hover:bg-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Confirm {selectedLine === "vertical" ? "Vertical" : "Horizontal"} Line & Showdown
          </button>
        </div>
      )}
    </section>
  );
}
