import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { sendPushFiltered } from "@/lib/services/push";
import { getFriendIds } from "@/lib/friends";

async function getUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return (session?.user as { id?: string })?.id ?? null;
}

export async function GET() {
  // Hide categories the logged-in user can't join: a male user shouldn't see
  // female-only pachangas in the listing, and vice versa. Mixed (X) is always
  // visible. Anonymous visitors see everything.
  const userId = await getUserId();
  let excludedCategory: "M" | "F" | null = null;
  if (userId) {
    const me = await db.user.findUnique({ where: { id: userId }, select: { gender: true } });
    if (me?.gender === "MALE") excludedCategory = "F";
    else if (me?.gender === "FEMALE") excludedCategory = "M";
  }

  // Privadas: solo las ven el organizador, quien ya está apuntado y los
  // amigos del organizador. Al resto les llegan por enlace.
  const privateVisibility = userId
    ? {
        OR: [
          { isPrivate: false },
          { organizerId: { in: [userId, ...(await getFriendIds(userId))] } },
          {
            participations: {
              some: { userId, status: { in: ["CONFIRMED" as const, "WAITLIST" as const] } },
            },
          },
        ],
      }
    : { isPrivate: false };

  const pachangas = await db.pachanga.findMany({
    where: {
      date: { gte: new Date() },
      ...(excludedCategory ? { category: { not: excludedCategory } } : {}),
      ...privateVisibility,
    },
    include: {
      court: true,
      organizer: { select: { id: true, name: true, level: true } },
      participations: {
        where: { status: { in: ["CONFIRMED", "WAITLIST"] } },
        include: { user: { select: { id: true, name: true, level: true, gender: true } } },
        orderBy: { joinedAt: "asc" },
      },
      _count: { select: { participations: { where: { status: "CONFIRMED" } } } },
    },
    orderBy: { date: "asc" },
  });

  return NextResponse.json(pachangas);
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getUserId();
    if (!userId) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    const body = await req.json();
    const {
      category,
      date,
      duration = 90,
      courtId,
      levelMin = 1,
      levelMax = 5,
      maxPlayers = 4,
      price = 0,
      notes,
    } = body;
    const isPrivate = body.isPrivate === true;

    if (!category || !date || !courtId) {
      return NextResponse.json(
        { error: "category, date, and courtId are required" },
        { status: 400 },
      );
    }

    const start = new Date(date);
    if (Number.isNaN(start.getTime())) {
      return NextResponse.json({ error: "Fecha no válida" }, { status: 400 });
    }
    if (start.getTime() < Date.now() - 5 * 60_000) {
      return NextResponse.json({ error: "No se puede crear una pachanga en el pasado" }, { status: 400 });
    }

    const creator = await db.user.findUnique({ where: { id: userId }, select: { gender: true } });
    if (category === "M" && creator?.gender !== "MALE") {
      return NextResponse.json({ error: "Solo los hombres pueden crear pachangas masculinas" }, { status: 403 });
    }
    if (category === "F" && creator?.gender !== "FEMALE") {
      return NextResponse.json({ error: "Solo las mujeres pueden crear pachangas femeninas" }, { status: 403 });
    }

    const pachanga = await db.pachanga.create({
      data: {
        category,
        date: new Date(date),
        duration,
        courtId,
        levelMin,
        levelMax,
        maxPlayers,
        price,
        notes: notes || null,
        isPrivate,
        status: "OPEN",
        organizerId: userId,
        participations: {
          create: {
            userId,
            status: "CONFIRMED",
          },
        },
      },
      include: {
        court: true,
        organizer: { select: { id: true, name: true } },
      },
    });

    // Una privada no se anuncia: se avisará cuando el organizador la abra.
    if (isPrivate) {
      return NextResponse.json(pachanga, { status: 201 });
    }

    // Send push notification filtered by preferences
    const catName = { M: "Masculino", F: "Femenino", X: "Mixto" }[category as "M" | "F" | "X"] || category;
    const d = new Date(date);
    const dayNames = ["Dom", "Lun", "Mar", "Mie", "Jue", "Vie", "Sab"];
    const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    const dateStr = `${dayNames[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]}`;
    const timeStr = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

    sendPushFiltered(
      {
        title: `Nueva pachanga ${catName}`,
        body: `${dateStr} · ${timeStr}h · ${pachanga.court.name} · ${price}€`,
        url: `/pachangas/${pachanga.id}`,
        tag: `new-pachanga-${pachanga.id}`,
      },
      {
        category,
        levelMin,
        levelMax,
        courtId,
        excludeUserId: userId,
      },
    ).catch((err) => console.error("[push] new pachanga notify error:", err));

    return NextResponse.json(pachanga, { status: 201 });
  } catch (err) {
    console.error("[api/pachangas] POST error:", err);
    return NextResponse.json(
      { error: "Failed to create pachanga" },
      { status: 500 },
    );
  }
}
