import {
  CATEGORIES, FY, TOD_SLOTS, todPct, ELECTRICITY_DUTY, TOSE_RS_PER_KWH,
  BILLING_DEMAND_FLOOR, fyIndexFor,
} from "./tariffs.js";

const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

export function ratesFor(category, month) {
  const cat = CATEGORIES[category];
  if (!cat) throw new Error(`Unknown category ${category}`);
  const i = fyIndexFor(month);
  const [fixed, energy, wheeling] = cat.rates[i];
  return { fy: FY[i], fyIndex: i, fixed, energy, wheeling, ...cat };
}

/**
 * Recompute one MSEDCL bill from its inputs.
 * input: { category, month:'YYYY-MM', contractDemand, recordedMD, kWh, kVAh,
 *          todKVAh:{night,morning,solar,peak}, facPaise, edPct?, toseArea:'city'|'other',
 *          tosePaise?, todAmountOverride?, rateOverride?:{fixed,energy,wheeling} }
 */
export function computeBill(input) {
  const base = ratesFor(input.category, input.month);
  const rates = { ...base, ...(input.rateOverride || {}) };
  const monthNum = Number(input.month.split("-")[1]);
  const floor = BILLING_DEMAND_FLOOR[rates.supply];
  const floorDemand = floor * input.contractDemand;
  const billingDemand = Math.round(Math.max(input.recordedMD, floorDemand));
  const demandSetBy = input.recordedMD >= floorDemand ? "recorded" : "contract-floor";

  const lines = {};
  lines.demand = r2(billingDemand * rates.fixed);
  lines.energy = r2(input.kVAh * rates.energy);
  lines.wheeling = r2(input.kVAh * rates.wheeling);

  let tod = 0;
  const todBySlot = {};
  if (input.todAmountOverride != null) {
    tod = input.todAmountOverride;
  } else if (input.todKVAh) {
    for (const s of TOD_SLOTS) {
      const units = input.todKVAh[s.id] || 0;
      const amt = r2(units * rates.energy * todPct(s.id, rates.fyIndex, monthNum, rates.kind));
      todBySlot[s.id] = amt;
      tod += amt;
    }
  }
  lines.tod = r2(tod);
  lines.fac = r2(input.kVAh * (input.facPaise || 0) / 100);
  const edBase = r2(lines.demand + lines.energy + lines.wheeling + lines.tod + lines.fac);
  const edPct = input.edPct != null ? input.edPct : (ELECTRICITY_DUTY[rates.kind] ?? 0);
  lines.electricityDuty = r2(edBase * edPct);
  const toseRate = input.tosePaise != null ? input.tosePaise / 100 : TOSE_RS_PER_KWH[input.toseArea || "other"];
  lines.taxOnSale = r2(input.kWh * toseRate);
  const total = r2(edBase + lines.electricityDuty + lines.taxOnSale);

  return {
    rates: { fy: rates.fy, fixed: rates.fixed, energy: rates.energy, wheeling: rates.wheeling, label: rates.label, supply: rates.supply, kind: rates.kind },
    billingDemand, floorDemand: r2(floorDemand), demandSetBy, edBase, edPct, toseRate,
    lines, todBySlot, total, totalRounded: Math.round(total / 10) * 10,
    powerFactor: input.kVAh > 0 ? input.kWh / input.kVAh : null,
  };
}
