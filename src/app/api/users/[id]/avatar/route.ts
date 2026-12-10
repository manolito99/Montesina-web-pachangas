import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

// GET /api/users/[id]/avatar — foto de perfil subida por el usuario.
// Pública (como el nombre). La URL lleva ?v=<timestamp>, así que se puede
// cachear indefinidamente: al cambiar la foto cambia la URL.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const avatar = await db.userAvatar.findUnique({ where: { userId: params.id } });
  if (!avatar) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(avatar.data), {
    headers: {
      "Content-Type": avatar.mime,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
