import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeBill } from "../src/engine.js";
import { contractDemandLever, powerFactorLever, todShiftLever, solarLever, leaks } from "../src/levers.js";
import { todPct } from "../src/tariffs.js";

const { bills } = JSON.parse(readFileSync(new URL("../data/sample-bills.json", import.meta.url)));
const ht = bills.find((b) => b.id === "msedcl-ht-ia-dec-2025");
const lt = bills.find((b) => b.id === "msedcl-lt-vb-nov-2025");

test("reproduces MSEDCL's published HT-IA sample bill to the paisa", () => {
  const b = computeBill(ht.input);
  assert.equal(b.billingDemand, ht.printed.billedDemand);
  for (const k of ["demand", "energy", "wheeling", "tod", "fac", "electricityDuty", "taxOnSale"]) {
    assert.equal(b.lines[k], ht.printed[k], k);
  }
  assert.equal(b.total, ht.printed.totalCurrentBill);
  assert.equal(b.demandSetBy, "contract-floor");
});

test("reproduces MSEDCL's published LT industry sample bill", () => {
  const b = computeBill(lt.input);
  assert.equal(b.billingDemand, lt.printed.billedDemand);
  for (const k of ["demand", "energy", "wheeling", "tod", "taxOnSale"]) assert.equal(b.lines[k], lt.printed[k], k);
  assert.equal(b.totalRounded, lt.printed.totalRounded);
});

test("ToD table follows the March 2026 order", () => {
  assert.equal(todPct("solar", 1, 5, "industrial"), -0.15);
  assert.equal(todPct("solar", 1, 12, "industrial"), -0.25);
  assert.equal(todPct("solar", 2, 12, "industrial"), -0.30);
  assert.equal(todPct("peak", 1, 12, "industrial"), 0.25);
  assert.equal(todPct("night", 1, 12, "industrial"), 0);
});

test("tariff year switches on 1 April", () => {
  assert.equal(computeBill({ ...ht.input, month: "2026-03" }).rates.energy, 8.68);
  assert.equal(computeBill({ ...ht.input, month: "2026-04" }).rates.energy, 8.44);
});

test("levers only claim savings when they apply", () => {
  const fy27 = { ...ht.input, month: "2026-04" };
  const cd = contractDemandLever(fy27, "2026-04", 130);
  assert.ok(cd.applies && cd.suggested === 143 && cd.saving > 0);
  assert.equal(contractDemandLever(fy27, "2026-04", 300).applies, false);
  assert.ok(powerFactorLever(fy27, "2026-04", 0.99).saving > 0);
  assert.equal(powerFactorLever({ ...fy27, kVAh: fy27.kWh }, "2026-04").applies, false);
  assert.ok(todShiftLever(fy27, "2026-04", 0.2).saving > 0);
});

test("solar lever never counts more self-use than solar-hour consumption", () => {
  const ghi = { 1: 4.9171, 2: 5.7701, 3: 6.6084, 4: 7.1885, 5: 7.1875, 6: 4.7801, 7: 3.2568, 8: 3.2878, 9: 4.3013, 10: 5.1658, 11: 4.896, 12: 4.6037 };
  const huge = solarLever({ ...ht.input, month: "2026-04" }, "2026-04", { kWp: 2000, ghiByMonth: ghi, capexPerKWp: 50000 });
  assert.ok(huge.selfUsedKWh <= 12 * ht.input.todKVAh.solar * (ht.input.kWh / ht.input.kVAh) + 1);
  assert.ok(huge.spilledKWh > 0);
});

test("leaks explain the demand floor", () => {
  const l = leaks(ht.input);
  assert.equal(l.leaks[0].id, "demand");
  assert.equal(l.leaks[0].amount, (210 - 123) * 600);
});

test("best solar size is not oversized for the load", async () => {
  const { bestSolarSize } = await import("../src/levers.js");
  const ghi = { 1: 4.9171, 2: 5.7701, 3: 6.6084, 4: 7.1885, 5: 7.1875, 6: 4.7801, 7: 3.2568, 8: 3.2878, 9: 4.3013, 10: 5.1658, 11: 4.896, 12: 4.6037 };
  const best = bestSolarSize({ ...ht.input, month: "2026-04" }, "2026-04", { ghiByMonth: ghi, capexPerKWp: 50000, gscPerUnit: 1.42 });
  assert.ok(best.kWp > 5 && best.kWp < 100, `best ${best.kWp}`);
  assert.ok(best.npv > 0);
});

test("contract demand advice keeps a size-based category", () => {
  const r = contractDemandLever({ ...lt.input, todAmountOverride: undefined, todKVAh: { night: 0, morning: 0, solar: 0, peak: 0 } }, "2026-04", 1.28);
  assert.equal(r.suggested, 20);
  assert.ok(r.heldByCategory);
});
