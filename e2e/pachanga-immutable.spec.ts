import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { seedE2E, cleanupE2E, E2E_EMAILS } from "./helpers/fixtures";
import { login } from "./helpers/login";
import { newTestContext } from "./helpers/context";

test.describe("pachanga terminada = inmutable", () => {
  test.afterEach(async () => {
    await cleanupE2E();
  });

  test("ni el organizador puede tocar una pachanga ya jugada", async ({ browser }) => {
    const { pachangaId, bobId, carolId } = await seedE2E(); // Alice organiza; Alice + Bob confirmados

    // Llevarla al pasado: empezó hace 3h y duraba 90 min
    const db = new PrismaClient();
    try {
      await db.pachanga.update({
        where: { id: pachangaId },
        data: { date: new Date(Date.now() - 3 * 3600_000) },
      });
    } finally {
      await db.$disconnect();
    }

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

      const detail = (await (await alice.request.get(`/api/pachangas/${pachangaId}`)).json()) as {
        participations: { id: string; userId: string | null }[];
      };
      const bobParticipation = detail.participations.find((p) => p.userId === bobId)!;

      const blocked = [
        await alice.request.put(`/api/pachangas/${pachangaId}`, { data: { notes: "cambio" } }),
        await alice.request.patch(`/api/pachangas/${pachangaId}`, { data: { category: "X" } }),
        await alice.request.post(`/api/pachangas/${pachangaId}/guests`, { data: { name: "Pepe" } }),
        await alice.request.post(`/api/pachangas/${pachangaId}/friends`, { data: { userId: carolId } }),
        await alice.request.delete(`/api/pachangas/${pachangaId}/participations/${bobParticipation.id}`),
        await alice.request.delete(`/api/pachangas/${pachangaId}`),
        await carol.request.post(`/api/pachangas/${pachangaId}/join`),
        await bob.request.delete(`/api/pachangas/${pachangaId}/join`),
      ];
      for (const res of blocked) {
        expect(res.status(), await res.text()).toBe(400);
      }

      // Sigue igual: 2 jugadores, mismas notas
      const after = (await (await alice.request.get(`/api/pachangas/${pachangaId}`)).json()) as {
        notes: string;
        participations: unknown[];
      };
      expect(after.participations).toHaveLength(2);
      expect(after.notes).toBe("[e2e] pachanga de tests");

      // El chat sigue abierto ("buen partido")
      const chat = await bob.request.post(`/api/pachangas/${pachangaId}/chat`, { data: { text: "buen partido" } });
      expect(chat.ok()).toBeTruthy();

      // Tampoco se puede crear una pachanga en el pasado
      const courts = (await (await alice.request.get("/api/courts")).json()) as { id: string }[];
      const res = await alice.request.post("/api/pachangas", {
        data: { category: "X", date: new Date(Date.now() - 86_400_000).toISOString(), courtId: courts[0].id },
      });
      expect(res.status()).toBe(400);

      // UI del organizador: solo lectura
      await alice.goto(`/pachangas/${pachangaId}`);
      await expect(alice.getByText("Terminada").first()).toBeVisible();
      await expect(alice.getByText("Esta pachanga ya se ha jugado")).toBeVisible();
      await expect(alice.getByRole("button", { name: /Editar pachanga/ })).toHaveCount(0);
      await expect(alice.getByRole("button", { name: /Eliminar pachanga/ })).toHaveCount(0);
      await expect(alice.getByRole("button", { name: /Quitar a/ })).toHaveCount(0);
      await expect(alice.getByRole("button", { name: /Apuntar a un amigo|Añadir externo/ })).toHaveCount(0);
      await expect(alice.getByRole("button", { name: /Salir de la lista|Apuntarme/ })).toHaveCount(0);
    } finally {
      await aliceCtx.close();
      await bobCtx.close();
      await carolCtx.close();
    }
  });
});
