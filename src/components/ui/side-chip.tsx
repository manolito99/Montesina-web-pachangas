import { cn } from "@/lib/utils";

export type PlaySide = "DERECHA" | "REVES" | "AMBOS";

export const SIDE_LABEL: Record<PlaySide, string> = {
  DERECHA: "Derecha",
  REVES: "Revés",
  AMBOS: "Ambos lados",
};

/** Chip pequeño con el lado de juego. No pinta nada si no lo ha indicado. */
export function SideChip({ side, className }: { side?: PlaySide | null; className?: string }) {
  if (!side) return null;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded border-[1px] border-ink/40 bg-paper px-1.5 py-px text-[9px] font-bold uppercase tracking-widest2 text-ink-2",
        className,
      )}
      title={`Juega de ${SIDE_LABEL[side].toLowerCase()}`}
    >
      {SIDE_LABEL[side]}
    </span>
  );
}

/** Selector Derecha / Revés / Ambos. Pulsar el elegido lo deselecciona. */
export function SidePicker({
  value,
  onChange,
}: {
  value: PlaySide | null;
  onChange: (v: PlaySide | null) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {(["DERECHA", "REVES", "AMBOS"] as const).map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onChange(value === s ? null : s)}
          aria-pressed={value === s}
          className={cn(
            "rounded-full border-[1.2px] border-ink px-4 py-2 text-sm font-semibold",
            value === s ? "bg-lime font-bold" : "bg-fill",
          )}
        >
          {SIDE_LABEL[s]}
        </button>
      ))}
    </div>
  );
}
