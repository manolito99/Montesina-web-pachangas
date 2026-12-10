import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";

const MAX_BYTES = 300 * 1024;

// Comprueba la firma real del fichero, no solo lo que dice el data URL
function sniffMime(buf: Buffer): string | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
}

async function getUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return (session?.user as { id?: string })?.id ?? null;
}

// POST /api/profile/avatar { image: "data:image/jpeg;base64,..." }
// El cliente ya la recorta y reduce a ~256px antes de subirla.
export async function POST(req: NextRequest) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const dataUrl = typeof body?.image === "string" ? body.image : "";
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    return NextResponse.json({ error: "Formato de imagen no válido" }, { status: 400 });
  }

  const buf = Buffer.from(match[2], "base64");
  if (buf.length === 0 || buf.length > MAX_BYTES) {
    return NextResponse.json({ error: "La imagen es demasiado grande" }, { status: 400 });
  }
  const mime = sniffMime(buf);
  if (!mime) {
    return NextResponse.json({ error: "El fichero no es una imagen válida" }, { status: 400 });
  }

  const avatar = await db.userAvatar.upsert({
    where: { userId },
    create: { userId, data: buf, mime },
    update: { data: buf, mime },
  });
  const image = `/api/users/${userId}/avatar?v=${avatar.updatedAt.getTime()}`;
  await db.user.update({ where: { id: userId }, data: { image } });

  return NextResponse.json({ image });
}

// DELETE /api/profile/avatar → quitar la foto (vuelve a las iniciales)
export async function DELETE() {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  await db.userAvatar.deleteMany({ where: { userId } });
  await db.user.update({ where: { id: userId }, data: { image: null } });
  return NextResponse.json({ image: null });
}
