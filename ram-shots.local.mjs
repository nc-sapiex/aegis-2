import { chromium } from "@playwright/test";
const B = process.env.BASE_URL,
  O = process.env.OUT,
  U = "/ram/7f25bb7e-cf33-446b-b801-d91c58c403a7",
  BR = "e09456a4-c5dc-4661-b244-432408f20ab5";
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({
  storageState: "playwright/.auth/cae.json",
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 2,
});
const p = await c.newPage();
p.on("response", (r) => r.status() >= 400 && console.log(r.status(), r.url()));
await p.goto(B + U);
await p.waitForTimeout(800);
await p.screenshot({ path: O + "/ram-final.png" });
await p.goto(B + "/pre-audit-profiling/" + BR);
await p.waitForTimeout(800);
console.log(
  (await p.locator("#main-content").innerText())
    .match(/Overall Average[\s\S]{0,160}/)?.[0]
    .replace(/\n+/g, " | "),
);
await p.goto(B + "/analytics");
await p.waitForTimeout(1200);
console.log(
  (await p.getByRole("row").allInnerTexts())
    .slice(1, 4)
    .map((t) => t.replace(/\s+/g, " ")),
);
await p.goto(B + "/ram");
await p.waitForTimeout(500);
console.log(
  (await p.getByRole("row").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")),
);
await b.close();
