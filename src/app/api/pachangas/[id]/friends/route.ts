import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/admin";
import { areFriends } from "@/lib/friends";
import { isPachangaOver, PACHANGA_OVER_ERROR } from "@/lib/pachanga";
import { sendPushToUsers } from "@/lib/services/push";

// POST /api/pachangas/[id]/friends { userId }
// El organizador (o admin) apunta directamente a un amigo suyo. Entra como
// jugador registrado (no como externo), así cuenta para sus stats.
export async function POST(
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
    include: {
      court: true,
      organizer: { select: { name: true } },
      _count: { select: { participations: { where: { status: "CONFIRMED" } } } },
    },
  });
  if (!pachanga) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const admin = isAdmin(userEmail);
  if (!admin && pachanga.organizerId !== userId) {
    return NextResponse.json({ error: "Solo el organizador puede apuntar a amigos" }, { status: 403 });
  }
  if (isPachangaOver(pachanga)) {
    return NextResponse.json({ error: PACHANGA_OVER_ERROR }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const friendId = typeof body?.userId === "string" ? body.userId : "";
  if (!friendId) {
    return NextResponse.json({ error: "Falta el amigo" }, { status: 400 });
  }

  if (!admin && !(await areFriends(userId, friendId))) {
    return NextResponse.json({ error: "Solo puedes apuntar a tus amigos" }, { status: 403 });
  }

  const friend = await db.user.findUnique({
    where: { id: friendId },
    select: { id: true, name: true, gender: true },
  });
  if (!friend) {
    return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
  }
  if (pachanga.category === "M" && friend.gender !== "MALE") {
    return NextResponse.json({ error: "Esta pachanga es solo para hombres" }, { status: 403 });
  }
  if (pachanga.category === "F" && friend.gender !== "FEMALE") {
    return NextResponse.json({ error: "Esta pachanga es solo para mujeres" }, { status: 403 });
  }

  const existing = await db.participation.findUnique({
    where: { userId_pachangaId: { userId: friendId, pachangaId: params.id } },
  });
  if (existing) {
    return NextResponse.json({ error: `${friend.name} ya está apuntado` }, { status: 409 });
  }

  const confirmedCount = pachanga._count.participations;
  const isFull = confirmedCount >= pachanga.maxPlayers;
  const waitlistCount = isFull
    ? await db.participation.count({ where: { pachangaId: params.id, status: "WAITLIST" } })
    : 0;

  const participation = await db.participation.create({
    data: {
      userId: friendId,
      pachangaId: params.id,
      status: isFull ? "WAITLIST" : "CONFIRMED",
      position: isFull ? waitlistCount + 1 : null,
    },
  });

  if (!isFull && confirmedCount + 1 >= pachanga.maxPlayers) {
    await db.pachanga.update({ where: { id: params.id }, data: { status: "FULL" } });
  }

  const d = pachanga.date;
  const dayNames = ["Dom", "Lun", "Mar", "Mie", "Jue", "Vie", "Sab"];
  const timeStr = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  sendPushToUsers(
    {
      title: `${pachanga.organizer.name ?? "Un amigo"} te ha apuntado a una pachanga`,
      body: `${dayNames[d.getDay()]} ${d.getDate()} · ${timeStr}h · ${pachanga.court.name}${isFull ? " · lista de espera" : ""}`,
      url: `/pachangas/${params.id}`,
      tag: `added-${params.id}`,
    },
    [friendId],
  ).catch((err) => console.error("[push] friend added error:", err));

  return NextResponse.json(participation, { status: 201 });
}
