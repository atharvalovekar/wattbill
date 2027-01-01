// Copies the static site, the engine and the data into dist/ for hosting. No bundler needed.
import { cpSync, rmSync, mkdirSync } from "node:fs";
const root = new URL("../", import.meta.url);
const dist = new URL("dist/", root);
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(new URL("site/", root), dist, { recursive: true });
cpSync(new URL("src/", root), new URL("src/", dist), { recursive: true });
mkdirSync(new URL("data/", dist), { recursive: true });
for (const f of ["sample-bills.json", "nasa_power_kalyan_climatology.json"]) cpSync(new URL(`data/${f}`, root), new URL(`data/${f}`, dist));
console.log("built dist/");
