import { computeBill } from "./engine.js";
import { TOD_SLOTS, CATEGORIES } from "./tariffs.js";

const r0 = (x) => Math.round(x);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Months of a year starting from a given 'YYYY-MM'.
export function monthsFrom(start, n = 12) {
  let [y, m] = start.split("-").map(Number);
  const out = [];
  for (let k = 0; k < n; k++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

function scaleTod(tod, factor) {
  const o = {};
  for (const s of TOD_SLOTS) o[s.id] = (tod[s.id] || 0) * factor;
  return o;
}

// Annual cost of a typical month repeated over 12 months (tariff and ToD follow each month).
export function annualCost(bill, startMonth) {
  return monthsFrom(startMonth).reduce((sum, month) => sum + computeBill({ ...bill, month }).total, 0);
}

/** Lever 1: right-size contract demand when the 75%/40% floor sets the billed demand. */
export function contractDemandLever(bill, startMonth, highestMD12m, headroom = 0.10) {
  const base = annualCost(bill, startMonth);
  // A category defined by load size ("above 20 kW") keeps its floor; going lower would change the category.
  const minDemand = CATEGORIES[bill.category].minDemand || 0;
  const suggested = Math.max(Math.ceil(highestMD12m * (1 + headroom)), minDemand);
  if (suggested >= bill.contractDemand) return { applies: false, suggested: bill.contractDemand, saving: 0 };
  const after = annualCost({ ...bill, contractDemand: suggested }, startMonth);
  return { applies: true, suggested, heldByCategory: suggested === minDemand && minDemand > 0, saving: r0(base - after) };
}

/** Lever 2: improve power factor (kVAh billing charges for reactive draw). */
export function powerFactorLever(bill, startMonth, targetPF = 0.99) {
  const pf = bill.kWh / bill.kVAh;
  if (pf >= targetPF) return { applies: false, currentPF: pf, saving: 0 };
  const newKVAh = bill.kWh / targetPF;
  const f = newKVAh / bill.kVAh;
  const base = annualCost(bill, startMonth);
  const after = annualCost({ ...bill, kVAh: newKVAh, todKVAh: scaleTod(bill.todKVAh, f) }, startMonth);
  return { applies: true, currentPF: pf, targetPF, kVAhSavedPerMonth: r0(bill.kVAh - newKVAh), saving: r0(base - after) };
}

/** Lever 3: move a share of evening-peak use into solar hours. */
export function todShiftLever(bill, startMonth, shareOfPeak = 0.2) {
  const moved = (bill.todKVAh.peak || 0) * shareOfPeak;
  const tod = { ...bill.todKVAh, peak: bill.todKVAh.peak - moved, solar: (bill.todKVAh.solar || 0) + moved };
  const base = annualCost(bill, startMonth);
  const after = annualCost({ ...bill, todKVAh: tod }, startMonth);
  return { applies: moved > 0, movedKVAhPerMonth: r0(moved), saving: r0(base - after) };
}

/**
 * Lever 4: rooftop solar, self-consumed in solar hours only (exports valued at zero, which is conservative).
 * ghiByMonth: NASA POWER kWh/m2/day by month index 1-12. pr: performance ratio (assumption, user-set).
 */
export function solarLever(bill, startMonth, opts) {
  const { kWp, ghiByMonth, pr = 0.75, capexPerKWp, gscPerUnit = 0, years = 25, discount = 0.10, degradation = 0.005 } = opts;
  const pf = bill.kWh / bill.kVAh;
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let firstYearGen = 0, firstYearUsed = 0, firstYearSaving = 0;
  for (const month of monthsFrom(startMonth)) {
    const m = Number(month.split("-")[1]);
    const gen = kWp * ghiByMonth[m] * days[m - 1] * pr; // kWh
    const solarKVAh = bill.todKVAh.solar || 0;
    const usedKVAh = clamp(gen / pf, 0, solarKVAh);
    const usedKWh = usedKVAh * pf;
    const before = computeBill({ ...bill, month }).total;
    const after = computeBill({
      ...bill, month,
      kWh: bill.kWh - usedKWh, kVAh: bill.kVAh - usedKVAh,
      todKVAh: { ...bill.todKVAh, solar: solarKVAh - usedKVAh },
    }).total;
    firstYearGen += gen; firstYearUsed += usedKWh;
    firstYearSaving += (before - after) - usedKWh * gscPerUnit;
  }
  const capex = kWp * capexPerKWp;
  let npv = -capex, cum = -capex, payback = null;
  for (let y = 1; y <= years; y++) {
    const cf = firstYearSaving * Math.pow(1 - degradation, y - 1);
    npv += cf / Math.pow(1 + discount, y);
    const prev = cum; cum += cf;
    if (payback === null && cum >= 0) payback = y - 1 + (-prev / cf);
  }
  return {
    kWp, capex: r0(capex), firstYearGenKWh: r0(firstYearGen), selfUsedKWh: r0(firstYearUsed),
    spilledKWh: r0(firstYearGen - firstYearUsed), firstYearSaving: r0(firstYearSaving),
    paybackYears: payback === null ? null : Math.round(payback * 10) / 10, npv: r0(npv),
    specificYield: r0(firstYearGen / kWp),
  };
}

/** Where the money goes in one bill, in plain terms. */
export function leaks(bill) {
  const b = computeBill(bill);
  const out = [];
  if (b.demandSetBy === "contract-floor") {
    const paidFor = b.billingDemand - bill.recordedMD;
    out.push({ id: "demand", title: "Paying for demand you did not use", amount: Math.round(paidFor * b.rates.fixed),
      detail: `Billed ${b.billingDemand} kVA (the ${Math.round(b.floorDemand / bill.contractDemand * 100)}% floor of your ${bill.contractDemand} kVA contract) but your meter peaked at ${bill.recordedMD} kVA.` });
  }
  const pfLossKVAh = bill.kVAh - bill.kWh;
  if (pfLossKVAh > 0) {
    out.push({ id: "pf", title: "Reactive power billed as energy", amount: Math.round(pfLossKVAh * (b.rates.energy + b.rates.wheeling)),
      detail: `Power factor ${(bill.kWh / bill.kVAh).toFixed(3)}: you were billed ${Math.round(pfLossKVAh)} kVAh more than the ${Math.round(bill.kWh)} kWh you used.` });
  }
  if (b.todBySlot.peak > 0) {
    out.push({ id: "peak", title: "Evening peak surcharge (17:00-24:00)", amount: Math.round(b.todBySlot.peak),
      detail: `${Math.round(bill.todKVAh.peak)} kVAh used in peak hours.` });
  }
  return { bill: b, leaks: out };
}

/** Try sizes in steps and return the one with the highest NPV (self-use only, so oversizing is penalised). */
export function bestSolarSize(bill, startMonth, opts, { min = 5, max = 1000, step = 5 } = {}) {
  let best = null;
  for (let kWp = min; kWp <= max; kWp += step) {
    const r = solarLever(bill, startMonth, { ...opts, kWp });
    if (!best || r.npv > best.npv) best = r;
  }
  return best;
}

/** Month-by-month generation against solar-hour use, for charts. */
export function solarMonthly(bill, startMonth, { kWp, ghiByMonth, pr = 0.75 }) {
  const pf = bill.kWh / bill.kVAh;
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return monthsFrom(startMonth).map((month) => {
    const m = Number(month.split("-")[1]);
    const gen = kWp * ghiByMonth[m] * days[m - 1] * pr;
    const solarKWh = (bill.todKVAh.solar || 0) * pf;
    return { month, gen: Math.round(gen), solarUse: Math.round(solarKWh), used: Math.round(Math.min(gen, solarKWh)) };
  });
}
