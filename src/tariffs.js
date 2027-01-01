// MSEDCL (Maharashtra) retail tariff data, transcribed from public regulator documents.
// Every number here has a source line. Nothing is estimated.
//
// Rates: MERC Order, Case No. 75 of 2025, dated 25 March 2026, Annexure II
//   (pages 94-103, "Category Wise Approved Tariff"), as published by MSEDCL at
//   https://www.mahadiscom.in/wp-content/uploads/2026/12/Rates-Order_75-of-2025_25032026.pdf
//   FY 2025-26 rates apply from 1 July 2025; later years from 1 April.
// Units: demand charge Rs/kVA/month; energy and wheeling charge Rs/kVAh
//   (MERC footnote: loads of 20 kW and above are billed per kVAh).

export const SOURCES = {
  rates: "MERC Order Case No. 75 of 2025 (25 Mar 2026), Annexure II, pp. 94-103",
  tod: "MERC Order Case No. 75 of 2025 (25 Mar 2026), para 18.13, Table 8, pp. 76-77; peak rate for industrial and commercial categories per footnote '#' to the same table in the 25 Jun 2025 review order (para 35.12)",
  css: "MERC Order Case No. 75 of 2025 (25 Mar 2026), Annexure III, pp. 104-106",
  ed: "MSEDCL Commercial Circular No. 329 (GoM notification ELD-2020/034/Energy, 31 Aug 2020): 7.5% of consumption charges for industrial consumers",
  tose: "MSEDCL Commercial Circular No. 354 (GoM notification VVK-2018/CR-161/Energy-1, 19 Dec 2025), effective 1 Dec 2025",
  billingDemandFloor: "MSEDCL published sample bills: HT-IA Dec 2025 bill bills 210 kVA on 280 kVA contract demand with 123 kVA recorded (75%); LT-V(B)(ii) Nov 2025 bill bills 24.4 kVA on 61 kVA (40%)",
};

export const FY = ["2025-26", "2026-27", "2027-28", "2028-29", "2029-30"];

// [fixed Rs/kVA/month, energy Rs/kVAh, wheeling Rs/kVAh] per FY, in FY order above.
export const CATEGORIES = {
  "HT-IA": {
    label: "HT I(A) Industry (11/22/33 kV)", supply: "HT", kind: "industrial",
    rates: [[600, 8.68, 0.74], [650, 8.44, 0.81], [700, 8.23, 0.82], [730, 7.52, 0.81], [750, 7.45, 0.80]],
  },
  "HT-II": {
    label: "HT II Commercial", supply: "HT", kind: "commercial",
    rates: [[600, 14.03, 0.74], [650, 13.72, 0.81], [700, 13.29, 0.82], [730, 12.47, 0.81], [750, 12.23, 0.80]],
  },
  "HT-VIII-A": {
    label: "HT VIII(A) Public Services - Government (e.g. govt hospitals)", supply: "HT", kind: "public",
    rates: [[600, 10.62, 0.74], [650, 10.35, 0.81], [700, 10.01, 0.82], [730, 9.18, 0.81], [750, 9.13, 0.80]],
  },
  "LT-V-B-ii": {
    label: "LT V(B)(ii) Industry above 20 kW", supply: "LT", kind: "industrial", minDemand: 20,
    rates: [[400, 7.76, 1.39], [420, 7.66, 1.52], [440, 7.50, 1.55], [460, 7.48, 1.54], [480, 7.51, 1.51]],
  },
  "LT-II-B": {
    label: "LT II(B) Commercial 20-50 kW", supply: "LT", kind: "commercial", minDemand: 20,
    rates: [[525, 12.83, 1.39], [550, 12.40, 1.52], [575, 12.29, 1.55], [600, 11.98, 1.54], [625, 11.93, 1.51]],
  },
  "LT-II-C": {
    label: "LT II(C) Commercial above 50 kW", supply: "LT", kind: "commercial", minDemand: 50,
    rates: [[525, 15.22, 1.39], [550, 14.89, 1.52], [575, 14.78, 1.55], [600, 14.37, 1.54], [625, 14.32, 1.51]],
  },
};

// Time-of-day slots. pct = share of the energy charge added (+) or rebated (-).
// Solar-hour rebate steps up after FY 2026-27 (footnote ^ to Table 8).
export const TOD_SLOTS = [
  { id: "night", label: "00:00-06:00", start: 0, end: 6 },
  { id: "morning", label: "06:00-09:00", start: 6, end: 9 },
  { id: "solar", label: "09:00-17:00 (solar hours)", start: 9, end: 17 },
  { id: "peak", label: "17:00-24:00 (peak)", start: 17, end: 24 },
];

export function todPct(slot, fyIndex, month /* 1-12 */, kind) {
  if (slot === "night" || slot === "morning") return 0;
  if (slot === "peak") return kind === "industrial" || kind === "commercial" ? 0.25 : 0.20;
  // solar
  const aprSep = month >= 4 && month <= 9;
  const later = fyIndex >= 2; // FY 2027-28 onward
  if (aprSep) return later ? -0.20 : -0.15;
  return later ? -0.30 : -0.25;
}

// Cross subsidy surcharge for open access, Rs/kWh (Annexure III), HT 11/22/33 kV.
export const CSS_RS_PER_KWH = { "2025-26": { "HT-IA": 2.12, "HT-II": 2.12 }, "2026-27": { "HT-IA": 2.11, "HT-II": 2.11 } };

export const ELECTRICITY_DUTY = { industrial: 0.075 }; // others: enter from your bill
export const TOSE_RS_PER_KWH = { city: 0.2894, other: 0.2790 };
export const BILLING_DEMAND_FLOOR = { HT: 0.75, LT: 0.40 };

export function fyIndexFor(date /* 'YYYY-MM' */) {
  const [y, m] = date.split("-").map(Number);
  const startYear = m >= 4 ? y : y - 1;
  const i = startYear - 2025;
  if (i < 0 || i >= FY.length) throw new Error(`No MERC tariff loaded for ${date}`);
  return i;
}
