import { test, expect } from "@playwright/test";
import { seedE2E, cleanupE2E, E2E_EMAILS } from "./helpers/fixtures";
import { login } from "./helpers/login";
import { newTestContext } from "./helpers/context";

// PNG 2x2 válido
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mP8z8DwnwEIGBmgAgAAJg8BAU8nBE8AAAAASUVORK5CYII=",
  "base64",
);

test.describe("perfil: foto y lado de juego", () => {
  test.afterEach(async () => {
    await cleanupE2E();
  });

  test("subir foto, elegir lado y que lo vean los demás", async ({ browser }) => {
    const { aliceId, pachangaId } = await seedE2E();

    const aliceCtx = await newTestContext(browser);
    const bobCtx = await newTestContext(browser);
    const alice = await aliceCtx.newPage();
    const bob = await bobCtx.newPage();

    try {
      await login(alice, E2E_EMAILS.alice);
      await login(bob, E2E_EMAILS.bob);

      // Validación del endpoint: un "png" que no es imagen se rechaza
      let res = await alice.request.post("/api/profile/avatar", {
        data: { image: `data:image/png;base64,${Buffer.from("hola").toString("base64")}` },
      });
      expect(res.status()).toBe(400);
      res = await alice.request.put("/api/profile", { data: { side: "CENTRO" } });
      expect(res.status()).toBe(400);

      // ── Editar perfil desde la UI ──
      await alice.goto("/perfil/editar");
      // Primero el lado y luego la foto: subir la foto refresca la sesión y
      // no debe pisar lo que aún no se ha guardado.
      const reves = alice.getByRole("button", { name: "Revés", exact: true });
      await reves.click();
      await alice.getByTestId("avatar-input").setInputFiles({
        name: "yo.png",
        mimeType: "image/png",
        buffer: PNG,
      });
      await expect(alice.getByRole("button", { name: "Cambiar foto" })).toBeVisible();
      await alice.waitForTimeout(1500);
      await expect(reves).toHaveAttribute("aria-pressed", "true");
      await alice.getByRole("button", { name: "Guardar cambios" }).click();
      await alice.waitForURL("**/perfil");
      await expect(alice.getByText("Revés").locator("visible=true").first()).toBeVisible();

      // La foto se sirve como JPEG (reducida en el cliente)
      const me = (await (await alice.request.get("/api/profile")).json()) as {
        user: { image: string; side: string };
      };
      expect(me.user.side).toBe("REVES");
      expect(me.user.image).toMatch(new RegExp(`^/api/users/${aliceId}/avatar\\?v=\\d+$`));
      res = await bob.request.get(me.user.image);
      expect(res.ok()).toBeTruthy();
      expect(res.headers()["content-type"]).toBe("image/jpeg");

      // ── Bob la reconoce al buscarla ──
      const found = (await (await bob.request.get("/api/users/search?q=Alice")).json()) as {
        id: string;
        image: string | null;
        side: string | null;
      }[];
      expect(found.find((u) => u.id === aliceId)).toMatchObject({ image: me.user.image, side: "REVES" });

      // ── …y en la lista de jugadores de la pachanga ──
      await bob.goto(`/pachangas/${pachangaId}`);
      await expect(bob.locator(`img[src="${me.user.image}"]`).first()).toBeVisible();

      // Quitar foto
      res = await alice.request.delete("/api/profile/avatar");
      expect(res.ok()).toBeTruthy();
      res = await bob.request.get(`/api/users/${aliceId}/avatar`);
      expect(res.status()).toBe(404);
    } finally {
      await aliceCtx.close();
      await bobCtx.close();
    }
  });
});
