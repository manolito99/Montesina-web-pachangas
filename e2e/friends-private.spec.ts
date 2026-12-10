import { test, expect, type Page } from "@playwright/test";
import { seedE2E, cleanupE2E, E2E_EMAILS } from "./helpers/fixtures";
import { login } from "./helpers/login";
import { newTestContext } from "./helpers/context";

type Entry = { friendshipId: string; user: { id: string; name: string } };

async function listIds(page: Page): Promise<string[]> {
  const res = await page.request.get("/api/pachangas");
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }[]).map((p) => p.id);
}

test.describe("amigos + pachangas privadas", () => {
  test.afterEach(async () => {
    await cleanupE2E();
  });

  test("flujo completo: amistad, privada, apuntar amigo, abrir a todos", async ({ browser, request }) => {
    const { bobId, carolId } = await seedE2E();

    const aliceCtx = await newTestContext(browser);
    const bobCtx = await newTestContext(browser);
    const carolCtx = await newTestContext(browser);
    const alice = await aliceCtx.newPage();
    const bob = await bobCtx.newPage();
    const carol = await carolCtx.newPage();

    try {
      await login(alice, E2E_EMAILS.alice);
      await login(bob, E2E_EMAILS.bob);
      await login(carol, E2E_EMAILS.carol);

      // ── Amistad Alice → Carol ──
      let res = await alice.request.post("/api/friends", { data: { userId: carolId } });
      expect(res.status()).toBe(201);
      res = await alice.request.post("/api/friends", { data: { userId: carolId } });
      expect(res.status()).toBe(409); // ya enviada

      const carolFriends = (await (await carol.request.get("/api/friends")).json()) as {
        incoming: Entry[];
      };
      expect(carolFriends.incoming).toHaveLength(1);
      // Solo quien la recibe puede aceptar
      res = await alice.request.put(`/api/friends/${carolFriends.incoming[0].friendshipId}`);
      expect(res.status()).toBe(403);
      res = await carol.request.put(`/api/friends/${carolFriends.incoming[0].friendshipId}`);
      expect(res.ok()).toBeTruthy();

      // El buscador devuelve a los amigos primero y marcados
      const search = (await (await alice.request.get("/api/users/search?q=E2E")).json()) as {
        id: string;
        isFriend: boolean;
      }[];
      expect(search[0]).toMatchObject({ id: carolId, isFriend: true });
      expect(search.find((u) => u.id === bobId)?.isFriend).toBe(false);

      // ── Alice crea una pachanga privada ──
      const courts = (await (await alice.request.get("/api/courts")).json()) as { id: string }[];
      const date = new Date();
      date.setDate(date.getDate() + 3);
      date.setHours(19, 0, 0, 0);
      res = await alice.request.post("/api/pachangas", {
        data: { category: "X", date: date.toISOString(), courtId: courts[0].id, isPrivate: true },
      });
      expect(res.status()).toBe(201);
      const { id: pachangaId } = (await res.json()) as { id: string };

      // Visible para Alice y su amiga Carol; no para Bob ni para anónimos
      expect(await listIds(alice)).toContain(pachangaId);
      expect(await listIds(carol)).toContain(pachangaId);
      expect(await listIds(bob)).not.toContain(pachangaId);
      const anon = (await (await request.get("/api/pachangas")).json()) as { id: string }[];
      expect(anon.map((p) => p.id)).not.toContain(pachangaId);

      // Pero con el enlace Bob sí la ve
      res = await bob.request.get(`/api/pachangas/${pachangaId}`);
      expect(res.ok()).toBeTruthy();

      // ── Apuntar amigos ──
      res = await alice.request.post(`/api/pachangas/${pachangaId}/friends`, { data: { userId: bobId } });
      expect(res.status()).toBe(403); // Bob no es amigo
      res = await alice.request.post(`/api/pachangas/${pachangaId}/friends`, { data: { userId: carolId } });
      expect(res.status()).toBe(201);
      res = await alice.request.post(`/api/pachangas/${pachangaId}/friends`, { data: { userId: carolId } });
      expect(res.status()).toBe(409);
      res = await bob.request.post(`/api/pachangas/${pachangaId}/friends`, { data: { userId: carolId } });
      expect(res.status()).toBe(403); // Bob no es el organizador

      // ── UI del organizador ──
      await alice.goto(`/pachangas/${pachangaId}`);
      await expect(alice.getByText("🔒 Privada").first()).toBeVisible();
      await expect(alice.getByText("Carol E2E").first()).toBeVisible();
      await expect(alice.getByRole("button", { name: /Abrir a todo el club/ }).first()).toBeVisible();

      await alice.goto("/amigos");
      await expect(alice.getByText("Mis amigos · 1")).toBeVisible();
      await expect(alice.getByText("Carol E2E")).toBeVisible();

      // ── Abrir a todos ──
      res = await bob.request.patch(`/api/pachangas/${pachangaId}`, { data: { isPrivate: false } });
      expect(res.status()).toBe(403);
      res = await alice.request.patch(`/api/pachangas/${pachangaId}`, { data: { isPrivate: false } });
      expect(res.ok()).toBeTruthy();
      expect(await listIds(bob)).toContain(pachangaId);
      res = await alice.request.patch(`/api/pachangas/${pachangaId}`, { data: { isPrivate: false } });
      expect(res.status()).toBe(400); // ya es pública

      // ── Quitar amigo ──
      const aliceFriends = (await (await alice.request.get("/api/friends")).json()) as { friends: Entry[] };
      res = await alice.request.delete(`/api/friends/${aliceFriends.friends[0].friendshipId}`);
      expect(res.ok()).toBeTruthy();
      const after = (await (await carol.request.get("/api/friends")).json()) as { friends: Entry[] };
      expect(after.friends).toHaveLength(0);
    } finally {
      await aliceCtx.close();
      await bobCtx.close();
      await carolCtx.close();
    }
  });
});
