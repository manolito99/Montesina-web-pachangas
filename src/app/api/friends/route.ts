import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { findFriendship } from "@/lib/friends";
import { sendPushToUsers } from "@/lib/services/push";

const userSelect = { id: true, name: true, level: true, gender: true, image: true, side: true } as const;

async function getUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return (session?.user as { id?: string })?.id ?? null;
}

// GET /api/friends → { friends, incoming, outgoing }
// friends/incoming/outgoing: [{ friendshipId, user }]
export async function GET() {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const rows = await db.friendship.findMany({
    where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
    include: { requester: { select: userSelect }, addressee: { select: userSelect } },
    orderBy: { createdAt: "desc" },
  });

  const friends = [];
  const incoming = [];
  const outgoing = [];
  for (const r of rows) {
    const other = r.requesterId === userId ? r.addressee : r.requester;
    const entry = { friendshipId: r.id, user: other };
    if (r.status === "ACCEPTED") friends.push(entry);
    else if (r.addresseeId === userId) incoming.push(entry);
    else outgoing.push(entry);
  }
  friends.sort((a, b) => (a.user.name ?? "").localeCompare(b.user.name ?? "", "es"));

  return NextResponse.json({ friends, incoming, outgoing });
}

// POST /api/friends { userId } → envía solicitud. Si el otro ya me la había
// enviado, se acepta directamente.
export async function POST(req: NextRequest) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const targetId = typeof body?.userId === "string" ? body.userId : "";
  if (!targetId || targetId === userId) {
    return NextResponse.json({ error: "Usuario no válido" }, { status: 400 });
  }

  const target = await db.user.findUnique({ where: { id: targetId }, select: { id: true } });
  if (!target) return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });

  const me = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
  const existing = await findFriendship(userId, targetId);

  if (existing) {
    if (existing.status === "ACCEPTED") {
      return NextResponse.json({ error: "Ya sois amigos" }, { status: 409 });
    }
    if (existing.requesterId === userId) {
      return NextResponse.json({ error: "Solicitud ya enviada" }, { status: 409 });
    }
    // Me la había enviado él → aceptar
    const accepted = await db.friendship.update({
      where: { id: existing.id },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });
    sendPushToUsers(
      {
        title: "Solicitud aceptada",
        body: `${me?.name ?? "Alguien"} y tú ya sois amigos`,
        url: "/amigos",
        tag: `friend-accepted-${accepted.id}`,
      },
      [targetId],
    ).catch((err) => console.error("[push] friend accepted error:", err));
    return NextResponse.json(accepted);
  }

  const created = await db.friendship.create({
    data: { requesterId: userId, addresseeId: targetId },
  });

  sendPushToUsers(
    {
      title: "Nueva solicitud de amistad",
      body: `${me?.name ?? "Alguien"} quiere añadirte como amigo`,
      url: "/amigos",
      tag: `friend-request-${created.id}`,
    },
    [targetId],
  ).catch((err) => console.error("[push] friend request error:", err));

  return NextResponse.json(created, { status: 201 });
}
