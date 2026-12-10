"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface Court {
  id: string;
  name: string;
  type: "INDOOR" | "OUTDOOR";
  isClub?: boolean;
}

interface EditablePachanga {
  id: string;
  date: string;
  duration: number;
  courtId: string;
  levelMin: number;
  levelMax: number;
  maxPlayers: number;
  price: string;
  notes: string | null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTimeInput = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// Mismas franjas que el wizard de creación
const SLOT_STARTS = ["08:00", "09:30", "11:00", "12:30", "14:00", "15:30", "17:00", "18:30", "20:00", "21:30"];
const DURATIONS = [60, 90, 120];

export function EditPachangaModal({
  pachanga,
  confirmedCount,
  onClose,
  onSaved,
}: {
  pachanga: EditablePachanga;
  confirmedCount: number;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const original = new Date(pachanga.date);
  const [day, setDay] = useState(toDateInput(original));
  const [time, setTime] = useState(toTimeInput(original));
  const [duration, setDuration] = useState(pachanga.duration);
  const [courtId, setCourtId] = useState(pachanga.courtId);
  const [levelMin, setLevelMin] = useState(pachanga.levelMin);
  const [levelMax, setLevelMax] = useState(pachanga.levelMax);
  const [maxPlayers, setMaxPlayers] = useState(pachanga.maxPlayers);
  const [price, setPrice] = useState(String(parseFloat(pachanga.price)).replace(".", ","));
  const [notes, setNotes] = useState(pachanga.notes ?? "");
  const [courts, setCourts] = useState<Court[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/courts")
      .then((r) => (r.ok ? r.json() : []))
      .then(setCourts)
      .catch(() => {});
  }, []);

  // Cerrar con Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const slots = SLOT_STARTS.includes(toTimeInput(original))
    ? SLOT_STARTS
    : [...SLOT_STARTS, toTimeInput(original)].sort();
  const durations = DURATIONS.includes(pachanga.duration)
    ? DURATIONS
    : [...DURATIONS, pachanga.duration].sort((a, b) => a - b);

  async function handleSave() {
    setError("");
    const [h, m] = time.split(":").map(Number);
    const newDate = new Date(`${day}T00:00:00`);
    newDate.setHours(h, m, 0, 0);
    const priceNum = parseFloat(price.replace(",", "."));

    if (Number.isNaN(newDate.getTime())) return setError("Fecha no válida");
    if (levelMin > levelMax) return setError("El nivel mínimo no puede ser mayor que el máximo");
    if (!Number.isFinite(priceNum) || priceNum < 0) return setError("Precio no válido");

    // Solo mandamos lo que cambia (así una pachanga en juego se puede
    // corregir sin que la fecha "pasada" bloquee el guardado)
    const changes: Record<string, unknown> = {};
    if (newDate.getTime() !== original.getTime()) changes.date = newDate.toISOString();
    if (duration !== pachanga.duration) changes.duration = duration;
    if (courtId !== pachanga.courtId) changes.courtId = courtId;
    if (levelMin !== pachanga.levelMin) changes.levelMin = levelMin;
    if (levelMax !== pachanga.levelMax) changes.levelMax = levelMax;
    if (maxPlayers !== pachanga.maxPlayers) changes.maxPlayers = maxPlayers;
    if (priceNum !== parseFloat(pachanga.price)) changes.price = priceNum;
    if ((notes.trim() || null) !== (pachanga.notes || null)) changes.notes = notes.trim() || null;

    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }

    const willNotify = "date" in changes || "courtId" in changes || "duration" in changes;
    if (willNotify && confirmedCount > 1 && !confirm("Se avisará a los apuntados del cambio. ¿Guardar?")) {
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/pachangas/${pachanga.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error || "No se pudo guardar");
        return;
      }
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  const today = toDateInput(new Date());
  const inputCls =
    "mt-1 block w-full rounded-md border-[1.5px] border-ink bg-fill px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-lime";
  const labelCls = "text-[11px] font-bold uppercase tracking-widest2 text-muted";

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label="Editar pachanga">
      <div className="absolute inset-0 bg-ink/50" onClick={onClose} />
      <div
        className="relative max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border-[1.5px] border-ink bg-paper p-5 md:max-w-lg md:rounded-2xl"
        style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-ink">Editar pachanga</h2>
          <button type="button" onClick={onClose} className="text-sm font-bold text-ink" aria-label="Cerrar">
            ✕
          </button>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelCls}>Día</span>
              <input type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>Hora</span>
              <select value={time} onChange={(e) => setTime(e.target.value)} className={inputCls}>
                {slots.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelCls}>Duración</span>
              <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} className={inputCls}>
                {durations.map((d) => (
                  <option key={d} value={d}>
                    {d} min
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelCls}>Pista</span>
              <select value={courtId} onChange={(e) => setCourtId(e.target.value)} className={inputCls}>
                {courts.length === 0 && <option value={courtId}>Cargando...</option>}
                {courts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.type === "INDOOR" ? "indoor" : "outdoor"}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelCls}>Nivel mínimo</span>
              <select value={levelMin} onChange={(e) => setLevelMin(Number(e.target.value))} className={inputCls}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelCls}>Nivel máximo</span>
              <select value={levelMax} onChange={(e) => setLevelMax(Number(e.target.value))} className={inputCls}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className={labelCls}>Plazas</span>
              <div className="mt-1 flex gap-2">
                {[2, 4].map((n) => {
                  const disabled = n < confirmedCount;
                  return (
                    <button
                      key={n}
                      type="button"
                      disabled={disabled}
                      onClick={() => setMaxPlayers(n)}
                      title={disabled ? `Ya hay ${confirmedCount} confirmados` : undefined}
                      className={cn(
                        "flex-1 rounded-full border-[1.5px] px-3 py-2 text-xs font-semibold",
                        maxPlayers === n ? "border-lime-deep bg-lime text-ink" : "border-ink bg-fill text-ink",
                        disabled && "cursor-not-allowed opacity-40",
                      )}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="block">
              <span className={labelCls}>Precio (€)</span>
              <input
                type="text"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className={inputCls}
              />
            </label>
          </div>

          <label className="block">
            <span className={labelCls}>Notas</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Ej: Llevo pelotas. Cancelo si llueve."
              className={inputCls}
            />
          </label>

          {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border-[1.5px] border-ink bg-fill px-4 py-2.5 text-sm font-bold text-ink"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex-1 rounded-md border-[1.5px] border-ink bg-lime px-4 py-2.5 text-sm font-bold text-ink shadow-neo-sm disabled:opacity-50"
            >
              {saving ? "Guardando..." : "Guardar cambios"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
