"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { MobileTabs } from "@/components/layout/mobile-tabs";
import { Avatar } from "@/components/ui/avatar";
import { LevelBalls } from "@/components/ui/level-balls";
import { SideChip, type PlaySide } from "@/components/ui/side-chip";

interface FriendUser {
  id: string;
  name: string | null;
  level: number;
  gender: "MALE" | "FEMALE";
  image: string | null;
  side?: PlaySide | null;
}

interface Entry {
  friendshipId: string;
  user: FriendUser;
}

interface FriendsData {
  friends: Entry[];
  incoming: Entry[];
  outgoing: Entry[];
}

function initial(name: string | null) {
  return (name ?? "?").charAt(0).toUpperCase();
}

export default function AmigosPage() {
  const { data: session, status } = useSession();
  const myId = (session?.user as { id?: string })?.id ?? null;

  const [data, setData] = useState<FriendsData | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FriendUser[]>([]);
  const [searching, setSearching] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/friends");
    if (res.ok) setData(await res.json());
  }, []);

  useEffect(() => {
    if (status === "authenticated") load();
  }, [status, load]);

  // Búsqueda con debounce: solo a partir de 2 letras
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      fetch(`/api/users/search?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((users: FriendUser[]) => setResults(users.filter((u) => u.id !== myId)))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 250);
    return () => clearTimeout(t);
  }, [query, myId]);

  async function act(fn: () => Promise<Response>) {
    setBusy(true);
    try {
      const res = await fn();
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "No se pudo completar la acción");
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  const sendRequest = (userId: string) =>
    act(() =>
      fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      }),
    );
  const accept = (id: string) => act(() => fetch(`/api/friends/${id}`, { method: "PUT" }));
  const remove = (id: string, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    return act(() => fetch(`/api/friends/${id}`, { method: "DELETE" }));
  };

  if (status === "loading" || (status === "authenticated" && !data)) {
    return (
      <Shell>
        <p className="py-16 text-center font-hand text-sm text-muted">Cargando amigos...</p>
      </Shell>
    );
  }

  if (status !== "authenticated" || !data) {
    return (
      <Shell>
        <div className="py-16 text-center">
          <p className="text-lg font-bold text-ink">Inicia sesión</p>
          <p className="mt-1 text-sm text-muted">Para tener amigos necesitas una cuenta.</p>
          <Link href="/login" className="mt-3 inline-block text-sm font-bold text-lime-deep">
            Entrar →
          </Link>
        </div>
      </Shell>
    );
  }

  // Estado de relación de cada usuario, para pintar el botón correcto en la búsqueda
  const relation = new Map<string, { kind: "friend" | "incoming" | "outgoing"; id: string }>();
  data.friends.forEach((e) => relation.set(e.user.id, { kind: "friend", id: e.friendshipId }));
  data.incoming.forEach((e) => relation.set(e.user.id, { kind: "incoming", id: e.friendshipId }));
  data.outgoing.forEach((e) => relation.set(e.user.id, { kind: "outgoing", id: e.friendshipId }));

  return (
    <Shell>
      <div>
        <h1 className="text-2xl font-extrabold text-ink">Amigos</h1>
        <p className="mt-1 font-hand text-sm text-muted">
          Tus amigos salen primero al montar torneos, puedes apuntarlos directamente a tus
          pachangas y ven tus pachangas privadas.
        </p>
      </div>

      {/* Buscar */}
      <section>
        <SectionTitle>Buscar jugadores</SectionTitle>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Escribe un nombre..."
          className="mt-2 block w-full rounded-md border-[1.5px] border-ink bg-fill px-3 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-lime"
        />
        {query.trim().length >= 2 && (
          <div className="mt-2 overflow-hidden rounded-lg border-[1.5px] border-ink">
            {searching && results.length === 0 ? (
              <p className="p-3 text-xs text-muted">Buscando...</p>
            ) : results.length === 0 ? (
              <p className="p-3 text-xs text-muted">Nadie con ese nombre.</p>
            ) : (
              results.map((u) => {
                const rel = relation.get(u.id);
                return (
                  <UserRow key={u.id} user={u}>
                    {rel?.kind === "friend" ? (
                      <span className="text-xs font-bold text-lime-deep">✓ Amigo</span>
                    ) : rel?.kind === "outgoing" ? (
                      <span className="text-xs font-semibold text-muted">Enviada</span>
                    ) : rel?.kind === "incoming" ? (
                      <SmallButton disabled={busy} onClick={() => accept(rel.id)} primary>
                        Aceptar
                      </SmallButton>
                    ) : (
                      <SmallButton disabled={busy} onClick={() => sendRequest(u.id)} primary>
                        + Añadir
                      </SmallButton>
                    )}
                  </UserRow>
                );
              })
            )}
          </div>
        )}
      </section>

      {/* Solicitudes recibidas */}
      {data.incoming.length > 0 && (
        <section>
          <SectionTitle>Solicitudes recibidas · {data.incoming.length}</SectionTitle>
          <div className="mt-2 overflow-hidden rounded-lg border-[1.5px] border-lime-deep bg-lime-soft/30">
            {data.incoming.map((e) => (
              <UserRow key={e.friendshipId} user={e.user}>
                <div className="flex gap-2">
                  <SmallButton disabled={busy} onClick={() => accept(e.friendshipId)} primary>
                    Aceptar
                  </SmallButton>
                  <SmallButton disabled={busy} onClick={() => remove(e.friendshipId)}>
                    ✕
                  </SmallButton>
                </div>
              </UserRow>
            ))}
          </div>
        </section>
      )}

      {/* Mis amigos */}
      <section>
        <SectionTitle>Mis amigos · {data.friends.length}</SectionTitle>
        {data.friends.length === 0 ? (
          <p className="mt-2 font-hand text-sm text-muted">
            Todavía no tienes amigos. Búscalos arriba por su nombre.
          </p>
        ) : (
          <div className="mt-2 overflow-hidden rounded-lg border-[1.5px] border-ink">
            {data.friends.map((e) => (
              <UserRow key={e.friendshipId} user={e.user}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(e.friendshipId, `¿Quitar a ${e.user.name} de tus amigos?`)}
                  className="text-[10px] font-bold uppercase tracking-widest2 text-rose-600 underline hover:text-rose-800 disabled:opacity-50"
                >
                  Quitar
                </button>
              </UserRow>
            ))}
          </div>
        )}
      </section>

      {/* Enviadas */}
      {data.outgoing.length > 0 && (
        <section>
          <SectionTitle>Solicitudes enviadas · {data.outgoing.length}</SectionTitle>
          <div className="mt-2 overflow-hidden rounded-lg border-[1.5px] border-dashed border-muted">
            {data.outgoing.map((e) => (
              <UserRow key={e.friendshipId} user={e.user}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(e.friendshipId)}
                  className="text-xs font-semibold text-muted underline hover:text-ink disabled:opacity-50"
                >
                  Cancelar
                </button>
              </UserRow>
            ))}
          </div>
        </section>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader variant="paper" />
      <main className="min-h-screen bg-paper pb-24">
        <div className="mx-auto max-w-xl space-y-6 p-4 md:p-6">{children}</div>
      </main>
      <SiteFooter />
      <MobileTabs active="Yo" />
    </>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[11px] font-bold uppercase tracking-widest2 text-muted">{children}</h2>
  );
}

function UserRow({ user, children }: { user: FriendUser; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b border-muted/30 bg-paper/60 px-3 py-2.5 last:border-b-0">
      <Avatar src={user.image} label={initial(user.name)} size={40} />
      <div className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-ink">{user.name ?? "Sin nombre"}</span>
        <span className="mt-0.5 flex items-center gap-2">
          <LevelBalls value={user.level} size={8} />
          <SideChip side={user.side} />
        </span>
      </div>
      {children}
    </div>
  );
}

function SmallButton({
  children,
  onClick,
  disabled,
  primary,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={
        primary
          ? "rounded-md border-[1.5px] border-ink bg-lime px-3 py-1 text-xs font-bold text-ink disabled:opacity-50"
          : "rounded-md border-[1.5px] border-ink bg-fill px-2.5 py-1 text-xs font-bold text-ink disabled:opacity-50"
      }
    >
      {children}
    </button>
  );
}
