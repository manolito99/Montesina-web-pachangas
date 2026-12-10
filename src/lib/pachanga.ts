// Reglas compartidas de pachangas (servidor y cliente).

/** Momento en que termina la pachanga (inicio + duración). */
export function pachangaEndsAt(p: { date: Date | string; duration: number }): Date {
  return new Date(new Date(p.date).getTime() + p.duration * 60_000);
}

/**
 * Una pachanga terminada (o cancelada/finalizada) es inmutable: ni datos, ni
 * jugadores, ni apuntarse/salirse, ni borrarla (salvo el admin). El chat sigue
 * abierto.
 */
export function isPachangaOver(
  p: { date: Date | string; duration: number; status?: string },
  now: number = Date.now(),
): boolean {
  if (p.status === "FINISHED" || p.status === "CANCELLED") return true;
  return pachangaEndsAt(p).getTime() <= now;
}

export const PACHANGA_OVER_ERROR = "La pachanga ya ha terminado y no se puede modificar";
