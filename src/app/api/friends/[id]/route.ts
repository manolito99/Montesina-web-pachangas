import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { sendPushToUsers } from "@/lib/services/push";

async function getUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return (session?.user as { id?: string })?.id ?? null;
}

// PUT /api/friends/[id] → aceptar (solo quien la recibe)
export async function PUT(_req: NextRequest, { params }: { params: { id: string } }) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const f = await db.friendship.findUnique({ where: { id: params.id } });
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (f.addresseeId !== userId) {
    return NextResponse.json({ error: "Solo quien recibe la solicitud puede aceptarla" }, { status: 403 });
  }
  if (f.status === "ACCEPTED") return NextResponse.json(f);

  const updated = await db.friendship.update({
    where: { id: f.id },
    data: { status: "ACCEPTED", acceptedAt: new Date() },
  });

  const me = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
  sendPushToUsers(
    {
      title: "Solicitud aceptada",
      body: `${me?.name ?? "Alguien"} y tú ya sois amigos`,
      url: "/amigos",
      tag: `friend-accepted-${f.id}`,
    },
    [f.requesterId],
  ).catch((err) => console.error("[push] friend accepted error:", err));

  return NextResponse.json(updated);
}

// DELETE /api/friends/[id] → rechazar, cancelar solicitud o quitar amigo
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const f = await db.friendship.findUnique({ where: { id: params.id } });
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (f.requesterId !== userId && f.addresseeId !== userId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await db.friendship.delete({ where: { id: f.id } });
  return NextResponse.json({ success: true });
}
