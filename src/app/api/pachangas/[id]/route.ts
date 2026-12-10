import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  sendPushToParticipants,
  sendPushFiltered,
  sendPushPlazaLibre,
  sendPushToUsers,
} from "@/lib/services/push";
import { isAdmin } from "@/lib/admin";
import { isPachangaOver, PACHANGA_OVER_ERROR } from "@/lib/pachanga";

const DAY_NAMES = ["Dom", "Lun", "Mar", "Mie", "Jue", "Vie", "Sab"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/**
 * PUT /api/pachangas/[id] — el organizador (o admin) edita los datos.
 * Campos editables (todos opcionales): date, duration, courtId, levelMin,
 * levelMax, maxPlayers, price, notes. La categoría no se toca aquí (solo
 * se puede pasar a mixto vía PATCH) para no dejar fuera a gente apuntada.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;
  const userEmail = session?.user?.email;
  if (!userId) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const pachanga = await db.pachanga.findUnique({
    where: { id: params.id },
    include: { court: true },
  });
  if (!pachanga) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!isAdmin(userEmail) && pachanga.organizerId !== userId) {
    return NextResponse.json({ error: "Solo el organizador puede editar la pachanga" }, { status: 403 });
  }
  if (isPachangaOver(pachanga)) {
    return NextResponse.json({ error: PACHANGA_OVER_ERROR }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Datos no válidos" }, { status: 400 });
  }

  const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
  const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

  // ── Validación campo a campo ──
  let date = pachanga.date;
  if (body.date !== undefined) {
    const d = new Date(String(body.date));
    if (Number.isNaN(d.getTime())) return bad("Fecha no válida");
    if (d.getTime() < Date.now()) return bad("La nueva fecha ya ha pasado");
    date = d;
  }

  let duration = pachanga.duration;
  if (body.duration !== undefined) {
    if (!isInt(body.duration) || body.duration < 30 || body.duration > 240) return bad("Duración no válida");
    duration = body.duration;
  }

  let courtId = pachanga.courtId;
  let courtName = pachanga.court.name;
  if (body.courtId !== undefined) {
    if (typeof body.courtId !== "string") return bad("Pista no válida");
    const court = await db.court.findUnique({ where: { id: body.courtId } });
    if (!court) return bad("Pista no encontrada");
    courtId = court.id;
    courtName = court.name;
  }

  let levelMin = pachanga.levelMin;
  let levelMax = pachanga.levelMax;
  if (body.levelMin !== undefined) {
    if (!isInt(body.levelMin) || body.levelMin < 1 || body.levelMin > 5) return bad("Nivel mínimo no válido");
    levelMin = body.levelMin;
  }
  if (body.levelMax !== undefined) {
    if (!isInt(body.levelMax) || body.levelMax < 1 || body.levelMax > 5) return bad("Nivel máximo no válido");
    levelMax = body.levelMax;
  }
  if (levelMin > levelMax) return bad("El nivel mínimo no puede ser mayor que el máximo");

  const confirmedCount = await db.participation.count({
    where: { pachangaId: params.id, status: "CONFIRMED" },
  });
  let maxPlayers = pachanga.maxPlayers;
  if (body.maxPlayers !== undefined) {
    if (body.maxPlayers !== 2 && body.maxPlayers !== 4) return bad("Las plazas deben ser 2 o 4");
    if (body.maxPlayers < confirmedCount) {
      return bad(`Ya hay ${confirmedCount} confirmados: quita a alguien antes de bajar las plazas`);
    }
    maxPlayers = body.maxPlayers;
  }

  let price = Number(pachanga.price);
  if (body.price !== undefined) {
    const p = typeof body.price === "number" ? body.price : Number(body.price);
    if (!Number.isFinite(p) || p < 0 || p > 999) return bad("Precio no válido");
    price = Math.round(p * 100) / 100;
  }

  let notes = pachanga.notes;
  if (body.notes !== undefined) {
    if (body.notes !== null && typeof body.notes !== "string") return bad("Notas no válidas");
    const n = typeof body.notes === "string" ? body.notes.trim() : "";
    if (n.length > 500) return bad("Las notas no pueden pasar de 500 caracteres");
    notes = n || null;
  }

  const dateChanged = date.getTime() !== pachanga.date.getTime();
  const courtChanged = courtId !== pachanga.courtId;
  const durationChanged = duration !== pachanga.duration;

  // ── Plazas: si se suben, entra gente de la lista de espera ──
  let promotedUserIds: string[] = [];
  let newConfirmed = confirmedCount;
  if (maxPlayers > confirmedCount) {
    const waitlist = await db.participation.findMany({
      where: { pachangaId: params.id, status: "WAITLIST" },
      orderBy: { joinedAt: "asc" },
      take: maxPlayers - confirmedCount,
    });
    if (waitlist.length) {
      await db.participation.updateMany({
        where: { id: { in: waitlist.map((w) => w.id) } },
        data: { status: "CONFIRMED", position: null },
      });
      promotedUserIds = waitlist.map((w) => w.userId).filter((id): id is string => !!id);
      newConfirmed += waitlist.length;
    }
  }
  const newStatus = newConfirmed >= maxPlayers ? "FULL" : "OPEN";

  const updated = await db.pachanga.update({
    where: { id: params.id },
    data: { date, duration, courtId, levelMin, levelMax, maxPlayers, price, notes, status: newStatus },
  });

  // Si cambia la hora, el recordatorio tiene que volver a salir
  if (dateChanged) {
    await db.participation.updateMany({
      where: { pachangaId: params.id },
      data: { reminderSentAt: null },
    });
  }

  // ── Avisos ──
  const label = `${DAY_NAMES[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]} · ${hhmm(date)}h · ${courtName}`;

  if (dateChanged || courtChanged || durationChanged) {
    const participants = await db.participation.findMany({
      where: {
        pachangaId: params.id,
        status: { in: ["CONFIRMED", "WAITLIST"] },
        userId: { not: null },
      },
      select: { userId: true },
    });
    const ids = participants
      .map((p) => p.userId)
      .filter((id): id is string => !!id && id !== userId && !promotedUserIds.includes(id));
    sendPushToUsers(
      {
        title: "La pachanga ha cambiado",
        body: `Ahora: ${label}${durationChanged ? ` · ${duration}min` : ""}`,
        url: `/pachangas/${params.id}`,
        tag: `edit-${params.id}`,
      },
      ids,
    ).catch((err) => console.error("[push] edit notify error:", err));
  }

  if (promotedUserIds.length) {
    sendPushToUsers(
      {
        title: "¡Tienes plaza!",
        body: `Has pasado de la lista de espera a confirmado · ${label}`,
        url: `/pachangas/${params.id}`,
        tag: `promoted-${params.id}`,
      },
      promotedUserIds,
    ).catch((err) => console.error("[push] promoted notify error:", err));
  }

  // Se han abierto plazas en una pachanga que estaba llena → plaza libre
  if (pachanga.status === "FULL" && newStatus === "OPEN" && !updated.isPrivate) {
    const catName = { M: "Masculino", F: "Femenino", X: "Mixto" }[updated.category];
    sendPushPlazaLibre(
      {
        title: `Plaza libre en pachanga ${catName}`,
        body: label,
        url: `/pachangas/${params.id}`,
        tag: `plaza-libre-${params.id}`,
      },
      { category: updated.category, courtId },
    ).catch((err) => console.error("[push] plaza libre error:", err));
  }

  return NextResponse.json(updated);
}

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } },
) {
  const pachanga = await db.pachanga.findUnique({
    where: { id: params.id },
    include: {
      court: true,
      organizer: { select: { id: true, name: true, level: true } },
      participations: {
        include: {
          user: { select: { id: true, name: true, level: true, gender: true, image: true, side: true } },
        },
        orderBy: { joinedAt: "asc" },
      },
      chatMessages: {
        include: { user: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!pachanga) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(pachanga);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;
  const userEmail = session?.user?.email;
  if (!userId) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as
    | { category?: unknown; isPrivate?: unknown }
    | null;
  const nextCategory = body?.category;
  // Dos cambios permitidos: convertir a mixto ({ category: "X" }) o abrir una
  // privada a todo el club ({ isPrivate: false }). Ninguno es reversible.
  const opening = body?.isPrivate === false;

  if (nextCategory !== "X" && !opening) {
    return NextResponse.json(
      { error: "Solo se permite convertir a mixto o abrir la pachanga a todos" },
      { status: 400 },
    );
  }

  const pachanga = await db.pachanga.findUnique({
    where: { id: params.id },
    include: { court: true },
  });
  if (!pachanga) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (!isAdmin(userEmail) && pachanga.organizerId !== userId) {
    return NextResponse.json(
      { error: "Solo el organizador puede modificar la pachanga" },
      { status: 403 },
    );
  }

  if (isPachangaOver(pachanga)) {
    return NextResponse.json({ error: PACHANGA_OVER_ERROR }, { status: 400 });
  }

  if (opening) {
    if (!pachanga.isPrivate) {
      return NextResponse.json({ error: "La pachanga ya es pública" }, { status: 400 });
    }
    const opened = await db.pachanga.update({
      where: { id: params.id },
      data: { isPrivate: false },
    });

    // Ahora sí se anuncia, igual que una pachanga nueva.
    const catName = { M: "Masculino", F: "Femenino", X: "Mixto" }[opened.category];
    const d = opened.date;
    const dayNames = ["Dom", "Lun", "Mar", "Mie", "Jue", "Vie", "Sab"];
    const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    const confirmed = await db.participation.count({
      where: { pachangaId: params.id, status: "CONFIRMED" },
    });
    const faltan = opened.maxPlayers - confirmed;
    if (faltan > 0) {
      sendPushFiltered(
        {
          title: `Nueva pachanga ${catName}`,
          body: `${dayNames[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]} · ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}h · ${pachanga.court.name} · faltan ${faltan}`,
          url: `/pachangas/${params.id}`,
          tag: `new-pachanga-${params.id}`,
        },
        {
          category: opened.category,
          levelMin: opened.levelMin,
          levelMax: opened.levelMax,
          courtId: opened.courtId,
          excludeUserId: userId,
        },
      ).catch((err) => console.error("[push] open pachanga notify error:", err));
    }
    return NextResponse.json(opened);
  }

  if (pachanga.category === "X") {
    return NextResponse.json(
      { error: "La pachanga ya es mixta" },
      { status: 400 },
    );
  }

  // category is "M" or "F" here — both transitions to "X" are safe: existing
  // participants stay valid (X accepts any gender), no waitlist invalidation.
  const updated = await db.pachanga.update({
    where: { id: params.id },
    data: { category: "X" },
    include: {
      court: true,
      organizer: { select: { id: true, name: true, level: true } },
      participations: {
        include: { user: { select: { id: true, name: true, level: true, gender: true, image: true, side: true } } },
        orderBy: { joinedAt: "asc" },
      },
    },
  });

  // Push: tell the gender that just gained access. The gender hard-gate in
  // push.ts already prevents cross-gender leakage, so we mark the push as
  // category X and let the recipient's prefs (catMixto) filter naturally.
  const d = updated.date;
  const dayNames = ["Dom", "Lun", "Mar", "Mie", "Jue", "Vie", "Sab"];
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const dateStr = `${dayNames[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]}`;
  const timeStr = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  // Una privada no se anuncia a nadie hasta que se abra.
  if (updated.isPrivate) return NextResponse.json(updated);

  sendPushFiltered(
    {
      title: "Pachanga abierta a mixto",
      body: `${dateStr} · ${timeStr}h · ${updated.court.name}`,
      url: `/pachangas/${params.id}`,
      tag: `convert-mixed-${params.id}`,
    },
    {
      category: "X",
      levelMin: updated.levelMin,
      levelMax: updated.levelMax,
      courtId: updated.courtId,
      excludeUserId: userId,
    },
  ).catch((err) => console.error("[push] convert-mixed notify error:", err));

  return NextResponse.json(updated);
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;
  const userEmail = session?.user?.email;
  if (!userId) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const pachanga = await db.pachanga.findUnique({
    where: { id: params.id },
    include: { court: true },
  });

  if (!pachanga) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (!isAdmin(userEmail) && pachanga.organizerId !== userId) {
    return NextResponse.json({ error: "Solo el creador puede eliminar la pachanga" }, { status: 403 });
  }

  // Una pachanga jugada es historia (stats de los jugadores): solo el admin
  // puede borrarla, y sin avisar a nadie de una "cancelación".
  const over = isPachangaOver(pachanga);
  if (over && !isAdmin(userEmail)) {
    return NextResponse.json({ error: PACHANGA_OVER_ERROR }, { status: 400 });
  }

  // Notify participants before deleting
  const d = pachanga.date;
  const dayNames = ["Dom", "Lun", "Mar", "Mie", "Jue", "Vie", "Sab"];
  const timeStr = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (!over) sendPushToParticipants(
    {
      title: "Pachanga cancelada",
      body: `${dayNames[d.getDay()]} ${d.getDate()} · ${timeStr}h · ${pachanga.court.name}`,
      url: "/pachangas",
      tag: `cancel-${params.id}`,
    },
    params.id,
    userId,
  ).catch((err) => console.error("[push] cancel notify error:", err));

  await db.participation.deleteMany({ where: { pachangaId: params.id } });
  await db.chatMessage.deleteMany({ where: { pachangaId: params.id } });
  await db.pachanga.delete({ where: { id: params.id } });

  return NextResponse.json({ success: true });
}
