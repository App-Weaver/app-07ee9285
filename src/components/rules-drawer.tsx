"use client";

import { BookOpen, Lock, X } from "lucide-react";
import { VARIANTS } from "@/lib/poker/variants";

interface RulesViewerProps {
  selectedVariantId: string;
  onSelectVariant: (id: string) => void;
  onClose?: () => void;
  embedded?: boolean;
}

export function RulesViewer({
  selectedVariantId,
  onSelectVariant,
  onClose,
  embedded = false,
}: RulesViewerProps) {
  const variant = VARIANTS.find((v) => v.id === selectedVariantId) ?? VARIANTS[0];

  const body = (
    <div className="flex flex-col gap-4 lg:flex-row">
      {/* Variant List */}
      <nav
        aria-label="Poker variants rules list"
        className="flex shrink-0 flex-row gap-1.5 overflow-x-auto pb-2 lg:w-64 lg:flex-col lg:overflow-visible lg:pb-0"
      >
        {VARIANTS.map((v) => {
          const active = v.id === variant.id;
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => onSelectVariant(v.id)}
              className={`flex min-h-[42px] shrink-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                active
                  ? "border-amber-400 bg-amber-400/20 text-amber-200"
                  : "border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-600"
              }`}
            >
              <span className="truncate">{v.name}</span>
              {v.status !== "playable" && (
                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Selected Variant Plain-Language Rules */}
      <article className="flex-1 rounded-2xl border border-emerald-700/40 bg-slate-900/90 p-5 text-sm text-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-xl font-extrabold text-white">{variant.name}</h2>
            <p className="mt-0.5 text-xs text-emerald-300">{variant.tagline}</p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-extrabold uppercase ${
              variant.status === "playable"
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-amber-500/20 text-amber-300"
            }`}
          >
            {variant.status === "playable" ? "Playable · No-Limit" : "rules not set yet"}
          </span>
        </div>

        <p className="mt-4 leading-relaxed text-slate-200">{variant.rules.overview}</p>

        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <dt className="text-xs font-extrabold tracking-wider text-amber-300 uppercase">
              The Deal
            </dt>
            <dd className="mt-1 text-xs leading-relaxed text-slate-300">{variant.rules.deal}</dd>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <dt className="text-xs font-extrabold tracking-wider text-amber-300 uppercase">
              Wild Cards
            </dt>
            <dd className="mt-1 text-xs leading-relaxed text-slate-300">
              {variant.rules.wildCards}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <dt className="text-xs font-extrabold tracking-wider text-amber-300 uppercase">
              Extra Costs
            </dt>
            <dd className="mt-1 text-xs leading-relaxed text-slate-300">
              {variant.rules.extraCosts}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <dt className="text-xs font-extrabold tracking-wider text-amber-300 uppercase">
              Hand Rankings & Split Pots
            </dt>
            <dd className="mt-1 text-xs leading-relaxed text-slate-300">
              {variant.rules.handRankings}
            </dd>
          </div>
        </dl>

        <div className="mt-4 rounded-xl border border-emerald-800/50 bg-emerald-950/40 p-3.5">
          <h3 className="text-xs font-extrabold tracking-wider text-emerald-300 uppercase">
            Special Rules
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-200">
            {variant.rules.specialRules.map((rule, idx) => (
              <li key={idx}>{rule}</li>
            ))}
          </ul>
        </div>
      </article>
    </div>
  );

  if (embedded) {
    return body;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="House Rules Poker Variant Guide"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-emerald-600/50 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-amber-300">
            <BookOpen className="h-5 w-5" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-white">Variant Rules Guide</h2>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close rules guide"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="overflow-y-auto p-4">{body}</div>
      </div>
    </div>
  );
}
