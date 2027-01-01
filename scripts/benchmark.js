// Case study on MSEDCL's published HT-IA sample bill (Dec 2025), re-priced at FY 2026-27 tariffs.
// Writes results/case-study.json. Every input is from the bill, the MERC order or NASA POWER,
// except the assumptions listed in ASSUMPTIONS, which the site lets a user change.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { computeBill } from "../src/engine.js";
import { annualCost, contractDemandLever, powerFactorLever, todShiftLever, solarLever, bestSolarSize, leaks } from "../src/levers.js";

const { bills } = JSON.parse(readFileSync(new URL("../data/sample-bills.json", import.meta.url)));
const nasa = JSON.parse(readFileSync(new URL("../data/nasa_power_kalyan_climatology.json", import.meta.url)));
const M = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
const ghi = Object.fromEntries(M.map((k, i) => [i + 1, nasa.properties.parameter.ALLSKY_SFC_SW_DWN[k]]));

const ht = bills.find((b) => b.id === "msedcl-ht-ia-dec-2025");
const start = "2026-04";
const bill = { ...ht.input, month: start };
// The bill prints "75% of highest demand in preceding 11 months" as 95 kVA, so the 12-month high is 95/0.75.
const highestMD = Math.ceil(95 / 0.75);

const ASSUMPTIONS = {
  contractDemandHeadroom: 0.10, targetPF: 0.99, peakShare: 0.20,
  solar: { kWp: 100, pr: 0.75, capexPerKWp: 50000, gscPerUnit: 1.42, discount: 0.10, years: 25, degradation: 0.005 },
  sources: {
    capexPerKWp: "GreenTechLead, 25 Oct 2026: Rs 40-60 lakh for a 100 kW C&I rooftop system",
    gscPerUnit: "The Hitavada, 28 Mar 2026: Grid Support Charge Rs 1.42 (HT) reported from MERC's final review order; unit assumed per kWh generated",
  },
};

const reproduced = computeBill(ht.input);
const annualBase = annualCost(bill, start);
const levers = {
  contractDemand: contractDemandLever(bill, start, highestMD, ASSUMPTIONS.contractDemandHeadroom),
  powerFactor: powerFactorLever(bill, start, ASSUMPTIONS.targetPF),
  todShift: todShiftLever(bill, start, ASSUMPTIONS.peakShare),
  solar: solarLever(bill, start, { ...ASSUMPTIONS.solar, ghiByMonth: ghi }),
  solarBestSize: bestSolarSize(bill, start, { ...ASSUMPTIONS.solar, ghiByMonth: ghi }),
};
const recurring = levers.contractDemand.saving + levers.powerFactor.saving + levers.todShift.saving;
const out = {
  generated: new Date().toISOString().slice(0, 10),
  bill: ht.id,
  reproduction: { printed: ht.printed.totalCurrentBill, computed: reproduced.total, diff: Math.round((reproduced.total - ht.printed.totalCurrentBill) * 100) / 100 },
  annualCostFY27: Math.round(annualBase),
  highestMD12m: highestMD,
  leaks: leaks(ht.input).leaks,
  levers,
  noCapexSavingsPerYear: recurring,
  noCapexSavingsPct: Math.round(recurring / annualBase * 1000) / 10,
  assumptions: ASSUMPTIONS,
  nasaSpecificYieldCheck: Math.round(nasa.properties.parameter.ALLSKY_SFC_SW_DWN.ANN * 365 * ASSUMPTIONS.solar.pr),
};
mkdirSync(new URL("../results/", import.meta.url), { recursive: true });
writeFileSync(new URL("../results/case-study.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
