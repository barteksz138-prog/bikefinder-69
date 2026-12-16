import assert from "node:assert/strict";
import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";

const bike = { id: "3000000001", title: "Canyon Torque AL", price: 1050 };
const link = "https://www.kleinanzeigen.de/s-anzeige/torque/" + bike.id + "-217-1234";
let requested = false;
const app = await openApp({
  cfg: { discordBot: { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679" } },
  world: {
    search: () => [],
    detail: () => ({ ...bike, desc: "Canyon Torque AL, Baujahr 2021, gute Wartung, Fox 38 Performance, SRAM GX.", images: 0 }),
    ai: () => geminiResp(analysisJson({
      decyzja: "nie", oplaca_sie: false, cena_zakupu_eur: bike.price,
      szacowana_sprzedaz_eur: 950, powod_decyzji: "Niski szacunek sprzedaży",
    })),
    discord(body) {
      if (body.action === "config") return { ok: true, channels: { near: true, uncertain: true } };
      if (body.action === "claim" && !requested) {
        requested = true;
        return { ok: true, job: { id: "id", lease: "lease", listing: { id: bike.id, url: link } } };
      }
      return { ok: true };
    },
  },
});
try {
  await app.start();
  await app.waitUntil(() => app.st.discord.some((body) => body.action === "complete"), 25_000, "ocena z Discorda");
  const completed = app.st.discord.find((body) => body.action === "complete");
  assert.equal(completed.id, "id");
  assert.equal(completed.lease, "lease");
  assert.equal(completed.evaluation.url, link);
  assert.equal(completed.evaluation.verdict, "rejected");
  assert.match(completed.evaluation.reason, /Niski szacunek sprzedaży/);
  assert.equal(completed.evaluation.model, app.st.aiReqs.at(-1).model);
  assert.equal(app.st.discord.filter((body) => body.action === "publish").length, 0,
    "Ręczna ocena odpowiada pytającemu bez publikowania oferty w kanałach.");
  assert.deepEqual(app.st.errors, []);
  await app.stop();
  await app.waitStopped();
} finally {
  await app.close();
}

const blockedApp = await openApp({
  world: {
    search: () => ({ status: 402, headers: { "x-vercel-error": "DEPLOYMENT_DISABLED", "Retry-After": "75" } }),
    ai: () => { throw new Error("Nie powinno być oceny z niedostępnego wdrożenia"); },
  },
});
try {
  await blockedApp.start();
  await blockedApp.waitLog(/Vercel zwrócił HTTP 402 \(DEPLOYMENT_DISABLED\)/);
  await blockedApp.waitLog(/Cykl #1 zakończony/);
  assert.equal(Object.values(blockedApp.st.searchCalls).reduce((a, b) => a + b, 0), 1);
  assert.deepEqual(blockedApp.st.errors, []);
  await blockedApp.stop();
  await blockedApp.waitStopped();
} finally {
  await blockedApp.close();
  await closeBrowser();
}
console.log("DISCORD SCANNER TEST OK");
