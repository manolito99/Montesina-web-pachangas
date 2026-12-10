"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { MobileTabs } from "@/components/layout/mobile-tabs";
import { Avatar } from "@/components/ui/avatar";
import { LevelBalls } from "@/components/ui/level-balls";
import { SidePicker, type PlaySide } from "@/components/ui/side-chip";
import { cn } from "@/lib/utils";

interface Me {
  id: string;
  name: string | null;
  image: string | null;
  gender: "MALE" | "FEMALE";
  level: number;
  side: PlaySide | null;
}

const AVATAR_PX = 256;

/** Recorta al centro en cuadrado y reduce a 256px JPEG. Devuelve un data URL. */
function resizeToSquare(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - side) / 2;
      const sy = (img.naturalHeight - side) / 2;
      const canvas = document.createElement("canvas");
      canvas.width = AVATAR_PX;
      canvas.height = AVATAR_PX;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("canvas"));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen"));
    };
    img.src = url;
  });
}

function initials(name: string | null) {
  return (name ?? "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export default function EditarPerfilPage() {
  const router = useRouter();
  const { status, update } = useSession();
  const fileRef = useRef<HTMLInputElement>(null);
  // Cargar el perfil UNA vez: useSession().update() (tras subir la foto) cambia
  // el status y, sin esto, el formulario se recargaría pisando lo no guardado.
  const loadedRef = useRef(false);

  const [me, setMe] = useState<Me | null>(null);
  const [name, setName] = useState("");
  const [gender, setGender] = useState<"MALE" | "FEMALE">("MALE");
  const [level, setLevel] = useState(3);
  const [side, setSide] = useState<PlaySide | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (status !== "authenticated" || loadedRef.current) return;
    loadedRef.current = true;
    fetch("/api/profile")
      .then((r) => r.json())
      .then((d: { user: Me }) => {
        setMe(d.user);
        setName(d.user.name ?? "");
        setGender(d.user.gender);
        setLevel(d.user.level);
        setSide(d.user.side);
        setImage(d.user.image);
      })
      .catch(() => setError("No se pudo cargar tu perfil"));
  }, [status]);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setUploading(true);
    try {
      const dataUrl = await resizeToSquare(file);
      const res = await fetch("/api/profile/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: dataUrl }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "No se pudo subir la foto");
      setImage(json.image);
      await update(); // refresca la foto del header
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo subir la foto");
    } finally {
      setUploading(false);
    }
  }

  async function handleRemovePhoto() {
    if (!confirm("¿Quitar tu foto de perfil?")) return;
    setUploading(true);
    try {
      const res = await fetch("/api/profile/avatar", { method: "DELETE" });
      if (res.ok) {
        setImage(null);
        await update();
      }
    } finally {
      setUploading(false);
    }
  }

  async function handleSave() {
    setError("");
    if (name.trim().length < 2) return setError("Pon tu nombre (mínimo 2 letras)");
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), gender, level, side }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "No se pudo guardar");
      await update();
      router.push("/perfil");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar");
      setSaving(false);
    }
  }

  const labelCls = "text-[11px] font-bold uppercase tracking-widest2 text-muted";

  return (
    <>
      <SiteHeader variant="paper" />
      <main className="min-h-screen bg-paper pb-28">
        <div className="mx-auto max-w-xl space-y-6 p-4 md:p-6">
          <div className="flex items-center gap-3">
            <Link href="/perfil" className="text-lg font-bold text-ink" aria-label="Volver">
              &larr;
            </Link>
            <h1 className="text-2xl font-extrabold text-ink">Editar perfil</h1>
          </div>

          {status === "unauthenticated" ? (
            <p className="text-sm text-muted">
              <Link href="/login" className="font-bold text-lime-deep">Inicia sesión</Link> para editar tu perfil.
            </p>
          ) : !me ? (
            <p className="py-10 text-center font-hand text-sm text-muted">{error || "Cargando..."}</p>
          ) : (
            <>
              {/* Foto */}
              <section className="flex items-center gap-4">
                <Avatar src={image} label={initials(name || me.name)} size={88} lime={!image} />
                <div className="space-y-2">
                  <p className="font-hand text-sm text-muted">
                    Con foto los demás te reconocen al buscarte o al verte en una pachanga.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      disabled={uploading}
                      className="rounded-md border-[1.5px] border-ink bg-lime px-3 py-1.5 text-xs font-bold text-ink shadow-neo-sm disabled:opacity-50"
                    >
                      {uploading ? "Subiendo..." : image ? "Cambiar foto" : "Subir foto"}
                    </button>
                    {image && (
                      <button
                        type="button"
                        onClick={handleRemovePhoto}
                        disabled={uploading}
                        className="rounded-md border-[1.5px] border-ink bg-fill px-3 py-1.5 text-xs font-bold text-ink disabled:opacity-50"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFile}
                    className="hidden"
                    data-testid="avatar-input"
                  />
                </div>
              </section>

              {/* Nombre */}
              <label className="block">
                <span className={labelCls}>Nombre</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={50}
                  className="mt-1 block w-full rounded-md border-[1.5px] border-ink bg-fill px-3 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-lime"
                />
                <span className="mt-1 block font-hand text-xs text-muted">
                  Pon nombre y apellido para que no te confundan con otro.
                </span>
              </label>

              {/* Lado */}
              <div>
                <span className={labelCls}>¿De qué lado juegas?</span>
                <div className="mt-2">
                  <SidePicker value={side} onChange={setSide} />
                </div>
              </div>

              {/* Nivel */}
              <div>
                <span className={labelCls}>Nivel de juego</span>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setLevel(Math.max(1, level - 1))}
                    className="flex h-7 w-7 items-center justify-center rounded-full border-[1.2px] border-ink bg-fill text-sm font-bold"
                    aria-label="Bajar nivel"
                  >
                    -
                  </button>
                  <LevelBalls value={level} size={16} />
                  <button
                    type="button"
                    onClick={() => setLevel(Math.min(5, level + 1))}
                    className="flex h-7 w-7 items-center justify-center rounded-full border-[1.2px] border-ink bg-fill text-sm font-bold"
                    aria-label="Subir nivel"
                  >
                    +
                  </button>
                  <span className="font-hand text-sm text-ink-2">nivel {level}</span>
                </div>
              </div>

              {/* Género */}
              <div>
                <span className={labelCls}>Género</span>
                <div className="mt-2 flex gap-2">
                  {([
                    { value: "MALE" as const, label: "Hombre" },
                    { value: "FEMALE" as const, label: "Mujer" },
                  ]).map((g) => (
                    <button
                      key={g.value}
                      type="button"
                      onClick={() => setGender(g.value)}
                      className={cn(
                        "rounded-full border-[1.2px] border-ink px-4 py-2 text-sm font-semibold",
                        gender === g.value ? "bg-lime font-bold" : "bg-fill",
                      )}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}

              <div className="flex gap-2">
                <Link
                  href="/perfil"
                  className="rounded-md border-[1.5px] border-ink bg-fill px-4 py-2.5 text-sm font-bold text-ink"
                >
                  Cancelar
                </Link>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving || uploading}
                  className="flex-1 rounded-md border-[1.5px] border-ink bg-lime px-4 py-2.5 text-sm font-bold text-ink shadow-neo-sm disabled:opacity-50"
                >
                  {saving ? "Guardando..." : "Guardar cambios"}
                </button>
              </div>
            </>
          )}
        </div>
      </main>
      <SiteFooter />
      <MobileTabs active="Yo" />
    </>
  );
}
