import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { getFriendIds } from "@/lib/friends";

// GET /api/users/search?q=&gender=
// Devuelve los amigos del usuario primero (isFriend=true) y luego el resto.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string })?.id;
  if (!session || !userId) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const q = req.nextUrl.searchParams.get("q") || "";
  const gender = req.nextUrl.searchParams.get("gender");
  const where = {
    name: { contains: q, mode: "insensitive" as const },
    ...(gender === "MALE" || gender === "FEMALE" ? { gender: gender as "MALE" | "FEMALE" } : {}),
  };
  const select = { id: true, name: true, level: true, gender: true, image: true, side: true };

  const friendIds = await getFriendIds(userId);
  const [friends, others] = await Promise.all([
    friendIds.length
      ? db.user.findMany({ where: { ...where, id: { in: friendIds } }, select, orderBy: { name: "asc" } })
      : Promise.resolve([]),
    db.user.findMany({
      where: { ...where, id: { notIn: friendIds } },
      select,
      take: 50,
      orderBy: { name: "asc" },
    }),
  ]);

  return NextResponse.json([
    ...friends.map((u) => ({ ...u, isFriend: true })),
    ...others.map((u) => ({ ...u, isFriend: false })),
  ]);
}
