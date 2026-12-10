import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;

  if (!userId) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      gender: true,
      level: true,
      side: true,
      profileCompleted: true,
      createdAt: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
  }

  // Stats
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const [totalPlayed, totalCreated, thisMonth, upcoming, created] = await Promise.all([
    // Total pachangas where user participated (confirmed) and date is past
    db.participation.count({
      where: {
        userId,
        status: "CONFIRMED",
        pachanga: { date: { lt: now } },
      },
    }),
    // Total pachangas organized
    db.pachanga.count({ where: { organizerId: userId } }),
    // This month
    db.participation.count({
      where: {
        userId,
        status: "CONFIRMED",
        pachanga: { date: { gte: monthStart } },
      },
    }),
    // Upcoming pachangas (future, confirmed)
    db.pachanga.findMany({
      where: {
        date: { gte: now },
        participations: { some: { userId, status: "CONFIRMED" } },
      },
      include: {
        court: true,
        organizer: { select: { id: true, name: true } },
        _count: { select: { participations: { where: { status: "CONFIRMED" } } } },
      },
      orderBy: { date: "asc" },
      take: 10,
    }),
    // Created by user (recent)
    db.pachanga.findMany({
      where: { organizerId: userId },
      include: {
        court: true,
        organizer: { select: { id: true, name: true } },
        _count: { select: { participations: { where: { status: "CONFIRMED" } } } },
      },
      orderBy: { date: "desc" },
      take: 10,
    }),
  ]);

  // Category distribution for "favorite"
  const catCounts = await db.participation.groupBy({
    by: ["pachangaId"],
    where: { userId, status: "CONFIRMED" },
  });
  const pachangaIds = catCounts.map((c: { pachangaId: string }) => c.pachangaId);
  const cats = pachangaIds.length > 0
    ? await db.pachanga.groupBy({
        by: ["category"],
        where: { id: { in: pachangaIds } },
        _count: true,
        orderBy: { _count: { category: "desc" } },
      })
    : [];
  const favCategory = cats.length > 0
    ? { M: "Masculino", F: "Femenino", X: "Mixto" }[cats[0].category as "M" | "F" | "X"] || "—"
    : "—";

  // Attendance rate
  const totalConfirmed = await db.participation.count({
    where: { userId, status: "CONFIRMED" },
  });
  const totalInvolved = await db.participation.count({
    where: { userId },
  });
  const attendance = totalInvolved > 0
    ? `${Math.round((totalConfirmed / totalInvolved) * 100)}%`
    : "—";

  return NextResponse.json({
    user,
    stats: {
      played: totalPlayed,
      created: totalCreated,
      thisMonth,
      attendance,
      favCategory,
    },
    upcoming,
    created,
  });
}

export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;

  if (!userId) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  // Actualización parcial: solo se tocan los campos que vienen.
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const data: {
    name?: string;
    gender?: "MALE" | "FEMALE";
    level?: number;
    side?: "DERECHA" | "REVES" | "AMBOS" | null;
    profileCompleted: boolean;
  } = { profileCompleted: true };

  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (name.length < 2 || name.length > 50) {
      return NextResponse.json({ error: "El nombre debe tener entre 2 y 50 caracteres" }, { status: 400 });
    }
    data.name = name;
  }

  if (body.gender !== undefined) {
    if (body.gender !== "MALE" && body.gender !== "FEMALE") {
      return NextResponse.json({ error: "Género inválido" }, { status: 400 });
    }
    data.gender = body.gender;
  }

  if (body.level !== undefined) {
    const lvl = Number(body.level);
    if (!Number.isInteger(lvl) || lvl < 1 || lvl > 5) {
      return NextResponse.json({ error: "Nivel debe ser 1-5" }, { status: 400 });
    }
    data.level = lvl;
  }

  if (body.side !== undefined) {
    if (body.side !== null && body.side !== "DERECHA" && body.side !== "REVES" && body.side !== "AMBOS") {
      return NextResponse.json({ error: "Lado inválido" }, { status: 400 });
    }
    data.side = body.side as typeof data.side;
  }

  const user = await db.user.update({
    where: { id: userId },
    data,
    select: { id: true, name: true, gender: true, level: true, side: true, image: true },
  });

  return NextResponse.json(user);
}
