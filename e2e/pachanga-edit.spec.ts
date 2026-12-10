import { test, expect } from "@playwright/test";
import { seedE2E, cleanupE2E, E2E_EMAILS } from "./helpers/fixtures";
import { login } from "./helpers/login";
import { newTestContext } from "./helpers/context";

type Detail = {
  status: string;
  maxPlayers: number;
  date: string;
  courtId: string;
  notes: string | null;
  participations: { userId: string | null; status: string }[];
};

test.describe("editar pachanga", () => {
  test.afterEach(async () => {
    await cleanupE2E();
  });

  test("organizador edita datos, plazas y lista de espera", async ({ browser }) => {
    const { pachangaId, carolId } = await seedE2E(); // Alice organiza, Alice + Bob confirmados, 4 plazas

    const aliceCtx = await newTestContext(browser);
    const bobCtx = await newTestContext(browser);
    const carolCtx = await newTestContext(browser);
    const alice = await aliceCtx.newPage();
    const bob = await bobCtx.newPage();
    const carol = await carolCtx.newPage();
    const get = async () =>
      (await (await alice.request.get(`/api/pachangas/${pachangaId}`)).json()) as Detail;

    try {
      await login(alice, E2E_EMAILS.alice);
      await login(bob, E2E_EMAILS.bob);
      await login(carol, E2E_EMAILS.carol);

      // Solo el organizador
      let res = await bob.request.put(`/api/pachangas/${pachangaId}`, { data: { notes: "hack" } });
      expect(res.status()).toBe(403);

      // Validaciones
      res = await alice.request.put(`/api/pachangas/${pachangaId}`, { data: { levelMin: 4, levelMax: 2 } });
      expect(res.status()).toBe(400);
      res = await alice.request.put(`/api/pachangas/${pachangaId}`, {
        data: { date: new Date(Date.now() - 86_400_000).toISOString() },
      });
      expect(res.status()).toBe(400);
      res = await alice.request.put(`/api/pachangas/${pachangaId}`, { data: { maxPlayers: 3 } });
      expect(res.status()).toBe(400);

      // Bajar a 2 plazas → llena; Carol entra a lista de espera
      res = await alice.request.put(`/api/pachangas/${pachangaId}`, { data: { maxPlayers: 2 } });
      expect(res.ok()).toBeTruthy();
      expect((await get()).status).toBe("FULL");
      res = await carol.request.post(`/api/pachangas/${pachangaId}/join`);
      expect(res.status()).toBe(201);
      expect((await get()).participations.find((p) => p.userId === carolId)?.status).toBe("WAITLIST");

      // Subir a 4 → Carol pasa a confirmada y vuelve a estar abierta
      res = await alice.request.put(`/api/pachangas/${pachangaId}`, { data: { maxPlayers: 4 } });
      expect(res.ok()).toBeTruthy();
      let d = await get();
      expect(d.participations.find((p) => p.userId === carolId)?.status).toBe("CONFIRMED");
      expect(d.status).toBe("OPEN");

      // Con 3 confirmados no se puede bajar a 2
      res = await alice.request.put(`/api/pachangas/${pachangaId}`, { data: { maxPlayers: 2 } });
      expect(res.status()).toBe(400);

      // Cambiar fecha y pista
      const courts = (await (await alice.request.get("/api/courts")).json()) as { id: string }[];
      const otherCourt = courts.find((c) => c.id !== d.courtId)!;
      const newDate = new Date();
      newDate.setDate(newDate.getDate() + 4);
      newDate.setHours(20, 0, 0, 0);
      res = await alice.request.put(`/api/pachangas/${pachangaId}`, {
        data: { date: newDate.toISOString(), courtId: otherCourt.id },
      });
      expect(res.ok()).toBeTruthy();
      d = await get();
      expect(new Date(d.date).getTime()).toBe(newDate.getTime());
      expect(d.courtId).toBe(otherCourt.id);

      // UI: botón solo para el organizador; editar notas desde el modal
      await bob.goto(`/pachangas/${pachangaId}`);
      await expect(bob.getByText("Notas del organizador").first()).toBeVisible();
      await expect(bob.getByRole("button", { name: /Editar pachanga/ })).toHaveCount(0);

      await alice.goto(`/pachangas/${pachangaId}`);
      await alice.getByRole("button", { name: /Editar pachanga/ }).first().click();
      const dialog = alice.getByRole("dialog", { name: "Editar pachanga" });
      await dialog.locator("textarea").fill("Traigo bolas nuevas");
      await dialog.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(alice.getByText("Traigo bolas nuevas").first()).toBeVisible();
      expect((await get()).notes).toBe("Traigo bolas nuevas");
    } finally {
      await aliceCtx.close();
      await bobCtx.close();
      await carolCtx.close();
    }
  });
});
