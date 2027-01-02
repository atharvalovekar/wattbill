import { computeBill } from "./src/engine.js";
import { CATEGORIES, SOURCES, TOD_SLOTS, todPct, CSS_RS_PER_KWH, fyIndexFor } from "./src/tariffs.js";
import { annualCost, contractDemandLever, powerFactorLever, todShiftLever, solarLever, bestSolarSize, solarMonthly, leaks } from "./src/levers.js";

const $ = (s, r = document) => r.querySelector(s);
const inr = (x) => (x < 0 ? "−₹" : "₹") + Math.abs(Math.round(x)).toLocaleString("en-IN");
const inr2 = (x) => (x < 0 ? "−₹" : "₹") + Math.abs(x).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

const [samples, nasa] = await Promise.all([
  fetch("data/sample-bills.json").then((r) => r.json()),
  fetch("data/nasa_power_kalyan_climatology.json").then((r) => r.json()),
]);
const ghi = Object.fromEntries(MONTHS.map((k, i) => [i + 1, nasa.properties.parameter.ALLSKY_SFC_SW_DWN[k]]));

const form = $("#bill");
const catSel = form.elements.category;
for (const [id, c] of Object.entries(CATEGORIES)) catSel.add(new Option(c.label, id));

// HT: the bill prints "75% of highest demand in the preceding 11 months" as 95 kVA, so the 12-month high is 127 kVA.
// LT: the bill shows no 12-month history, so this month's reading is used.
const SAMPLE_EXTRA = { "msedcl-ht-ia-dec-2025": { highestMD: 127 }, "msedcl-lt-vb-nov-2025": { highestMD: 1.28 } };
let todOverride = null, toseOverride = null;

function loadSample(key) {
  const s = samples.bills.find((b) => b.id === (key === "lt" ? "msedcl-lt-vb-nov-2025" : "msedcl-ht-ia-dec-2025"));
  const i = s.input;
  form.elements.category.value = i.category; form.elements.month.value = i.month;
  form.elements.contractDemand.value = i.contractDemand; form.elements.recordedMD.value = i.recordedMD;
  form.elements.highestMD.value = SAMPLE_EXTRA[s.id].highestMD; form.elements.kWh.value = i.kWh; form.elements.kVAh.value = i.kVAh;
  const t = i.todKVAh || { night: 0, morning: 0, solar: 0, peak: 0 };
  form.elements.tod_night.value = t.night; form.elements.tod_morning.value = t.morning; form.elements.tod_solar.value = t.solar; form.elements.tod_peak.value = t.peak;
  form.elements.facPaise.value = i.facPaise ?? 0; form.elements.toseArea.value = i.toseArea || "other";
  form.elements.edPct.value = i.edPct != null ? i.edPct * 100 : "";
  todOverride = i.todAmountOverride ?? null;
  toseOverride = i.tosePaise ?? null;
  $("#tod-note").textContent = s.notes;
  document.querySelectorAll("[data-sample]").forEach((b) => b.classList.toggle("on", b.dataset.sample === key));
  if (key === "lt") { setVal("kWp", 5); }
  render(true);
}

function setVal(name, v) { const el = document.querySelector(`[name=${name}]`); el.value = v; }
const num = (v, d = 0) => (v === "" || v == null || Number.isNaN(Number(v)) ? d : Number(v));

function readBill() {
  const f = form.elements;
  const bill = {
    category: f.category.value, month: f.month.value,
    contractDemand: num(f.contractDemand.value), recordedMD: num(f.recordedMD.value),
    kWh: num(f.kWh.value), kVAh: num(f.kVAh.value, num(f.kWh.value)),
    todKVAh: { night: num(f.tod_night.value), morning: num(f.tod_morning.value), solar: num(f.tod_solar.value), peak: num(f.tod_peak.value) },
    facPaise: num(f.facPaise.value), toseArea: f.toseArea.value,
  };
  if (f.edPct.value !== "") bill.edPct = num(f.edPct.value) / 100;
  if (todOverride != null) bill.todAmountOverride = todOverride;
  if (toseOverride != null) bill.tosePaise = toseOverride;
  return { bill, highestMD: num(f.highestMD.value, bill.recordedMD) };
}

function receipt(b, bill) {
  const L = b.lines;
  const rows = [
    ["Demand", `${b.billingDemand} kVA × ₹${b.rates.fixed}`, L.demand, b.demandSetBy === "contract-floor" ? "hot" : ""],
    ["Energy", `${bill.kVAh.toLocaleString("en-IN")} kVAh × ₹${b.rates.energy}`, L.energy, ""],
    ["Wheeling", `× ₹${b.rates.wheeling}`, L.wheeling, ""],
    ["Time of day", "", L.tod, L.tod < 0 ? "neg" : L.tod > 0 ? "hot" : ""],
    ["Fuel adjustment", `${bill.facPaise} paise/unit`, L.fac, ""],
    ["Electricity duty", `${(b.edPct * 100).toFixed(2)}%`, L.electricityDuty, ""],
    ["Tax on sale", `${(b.toseRate * 100).toFixed(2)} paise × ${bill.kWh.toLocaleString("en-IN")} kWh`, L.taxOnSale, ""],
  ];
  $("#receipt").innerHTML = `<div class="meta">${b.rates.label} · tariff year ${b.rates.fy}</div>` +
    rows.map(([k, sub, v, cls]) => `<div class="row ${cls}"><span>${k}${sub ? ` <small>${sub}</small>` : ""}</span><span>${inr2(v)}</span></div>`).join("") +
    `<div class="row total"><span>Current bill</span><span>${inr2(b.total)}</span></div>`;
}

function renderLeaks(bill) {
  const { leaks: ls } = leaks(bill);
  $("#leaks").innerHTML = ls.length
    ? ls.map((l) => `<div class="leak"><h4>${l.title}<span>${inr(l.amount)}</span></h4><p>${l.detail}</p></div>`).join("")
    : `<p class="none">Nothing obvious on this bill.</p>`;
  const css = CSS_RS_PER_KWH["2026-27"][bill.category];
  if (css) $("#leaks").insertAdjacentHTML("beforeend", `<div class="leak" style="border-color:var(--ink3);background:var(--surface)"><h4>Open access is not free<span>₹${css}/kWh</span></h4><p>Green power bought through open access still pays MERC's cross-subsidy surcharge for FY 2026-27, before wheeling and other charges.</p></div>`);
}

function dial(bill) {
  const svg = $("#dial"); const cx = 120, cy = 120, R = 100;
  const colors = { night: "var(--tod-night)", morning: "var(--tod-morning)", solar: "var(--acc)", peak: "var(--bad)" };
  const arc = (a0, a1, r, w) => {
    const p = (a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `<path d="M${x0},${y0} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1},${y1}" stroke-width="${w}" fill="none"`;
  };
  const total = Object.values(bill.todKVAh).reduce((a, b) => a + b, 0) || 1;
  const m = Number(bill.month.split("-")[1]); const fyi = fyIndexFor(bill.month);
  const kind = CATEGORIES[bill.category].kind;
  let out = "";
  for (const s of TOD_SLOTS) {
    const a0 = (s.start / 24) * 2 * Math.PI, a1 = (s.end / 24) * 2 * Math.PI - 0.02;
    out += arc(a0, a1, R, 14) + ` style="stroke:${colors[s.id]}"/>`;
    const share = (bill.todKVAh[s.id] || 0) / total;
    out += arc(a0, a0 + Math.max(0.02, (a1 - a0) * Math.min(1, share * 2.5)), R - 22, 18) + ` style="stroke:${colors[s.id]}" opacity=".35"/>`;
    const mid = (a0 + a1) / 2, pct = todPct(s.id, fyi, m, kind);
    const tx = cx + (R + 0) * Math.sin(mid) * 0.55, ty = cy - (R) * Math.cos(mid) * 0.55;
    out += `<text x="${tx}" y="${ty}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" style="fill:${colors[s.id]}">${pct === 0 ? "±0" : (pct > 0 ? "+" : "") + Math.round(pct * 100) + "%"}</text>`;
  }
  for (const h of [0, 6, 12, 18]) {
    const a = (h / 24) * 2 * Math.PI;
    out += `<text x="${cx + 116 * Math.sin(a)}" y="${cy - 116 * Math.cos(a) + 4}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" style="fill:var(--ink2)">${String(h).padStart(2, "0")}</text>`;
  }
  out += `<text x="${cx}" y="${cy - 4}" text-anchor="middle" font-family="Space Grotesk, sans-serif" font-size="18" font-weight="700" style="fill:var(--ink)">${Math.round((bill.todKVAh.peak || 0) / total * 100)}%</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" font-family="Inter, sans-serif" font-size="9" style="fill:var(--ink2)">of ToD units in peak</text>`;
  svg.innerHTML = out;
}

function solarChart(rows) {
  const svg = $("#solarchart"); const W = 520, H = 220, pad = 34;
  const max = Math.max(...rows.map((r) => Math.max(r.gen, r.solarUse)), 1);
  const bw = (W - pad * 2) / rows.length;
  let s = `<line x1="${pad}" y1="${H - pad}" x2="${W - 10}" y2="${H - pad}" style="stroke:var(--rule)"/>`;
  rows.forEach((r, i) => {
    const x = pad + i * bw; const h = (r.gen / max) * (H - pad * 2); const u = (r.solarUse / max) * (H - pad * 2);
    s += `<rect x="${x + 4}" y="${H - pad - h}" width="${bw - 8}" height="${h}" rx="3" style="fill:var(--acc)" opacity=".85"><title>${r.month}: ${r.gen} kWh generated</title></rect>`;
    s += `<line x1="${x + 2}" x2="${x + bw - 2}" y1="${H - pad - u}" y2="${H - pad - u}" style="stroke:var(--ink)" stroke-width="2.5"/>`;
    s += `<text x="${x + bw / 2}" y="${H - pad + 14}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" style="fill:var(--ink2)">${MONTHS[Number(r.month.split("-")[1]) - 1].slice(0, 1)}</text>`;
  });
  s += `<rect x="${pad}" y="8" width="10" height="10" style="fill:var(--acc)"/><text x="${pad + 16}" y="17" font-size="11" font-family="Inter, sans-serif" style="fill:var(--ink2)">solar generated (NASA POWER sunshine)</text>`;
  s += `<line x1="${pad + 250}" x2="${pad + 262}" y1="13" y2="13" style="stroke:var(--ink)" stroke-width="2.5"/><text x="${pad + 268}" y="17" font-size="11" font-family="Inter, sans-serif" style="fill:var(--ink2)">your use in 09:00–17:00</text>`;
  svg.innerHTML = s;
}

const lv = (id) => $(`#lv-${id}`);
function outputs() {
  for (const el of document.querySelectorAll(".lever input[type=range]")) {
    const o = el.closest("label").querySelector("output");
    o.textContent = el.name === "headroom" || el.name === "peakShare" ? `${el.value}%` : el.name === "kWp" ? `${el.value} kWp` : el.value;
  }
}

function render(recalcSize = false) {
  outputs();
  let bill, highestMD;
  try { ({ bill, highestMD } = readBill()); fyIndexFor(bill.month); } catch (e) { $("#receipt").textContent = e.message; return; }
  if (!bill.kWh || !bill.kVAh) return;
  const b = computeBill(bill);
  receipt(b, bill); renderLeaks(bill); dial(bill);

  const start = $("[name=fy]").value; const clean = { ...bill }; delete clean.todAmountOverride;
  const headroom = num($("[name=headroom]").value) / 100, targetPF = num($("[name=targetPF]").value), peakShare = num($("[name=peakShare]").value) / 100;
  let cd, pf, tod;
  try {
    cd = contractDemandLever(clean, start, highestMD, headroom);
    pf = powerFactorLever(clean, start, targetPF);
    tod = todShiftLever(clean, start, peakShare);
  } catch (e) { return; }

  lv("cd").querySelector(".what").textContent = b.demandSetBy === "contract-floor"
    ? `MSEDCL bills at least ${Math.round(b.floorDemand / bill.contractDemand * 100)}% of your ${bill.contractDemand} kVA contract. Your meter's 12-month high is ${highestMD} kVA.`
    : `Your billed demand follows your meter, so the contract is not costing you extra.`;
  lv("cd").querySelector(".worth").innerHTML = cd.applies ? `${inr(cd.saving)} a year <small>· apply for ${cd.suggested} kVA${cd.heldByCategory ? ", the lowest this category allows" : ""}</small>` : `<span class="off">No saving at this headroom.</span>`;
  lv("pf").querySelector(".what").textContent = `Your power factor is ${(bill.kWh / bill.kVAh).toFixed(3)}. HT and large LT bills are charged per kVAh, so every bit of reactive power is billed like energy.`;
  lv("pf").querySelector(".worth").innerHTML = pf.applies ? `${inr(pf.saving)} a year <small>· before the cost of capacitors</small>` : `<span class="off">Already at or above target.</span>`;
  lv("tod").querySelector(".what").textContent = `Peak hours cost +25% of the energy charge; solar hours get 15–30% off, depending on the month and year.`;
  lv("tod").querySelector(".worth").innerHTML = tod.applies ? `${inr(tod.saving)} a year <small>· ${tod.movedKVAhPerMonth.toLocaleString("en-IN")} kVAh a month moved</small>` : `<span class="off">No peak use on this bill.</span>`;

  const sopts = { ghiByMonth: ghi, pr: num($("[name=pr]").value, 0.75), capexPerKWp: num($("[name=capex]").value, 50000), gscPerUnit: num($("[name=gsc]").value, 0) };
  if (recalcSize) { const best = bestSolarSize(clean, start, sopts); setVal("kWp", best.kWp); outputs(); }
  const kWp = num($("[name=kWp]").value, 5);
  const sol = solarLever(clean, start, { ...sopts, kWp });
  solarChart(solarMonthly(clean, start, { kWp, ghiByMonth: ghi, pr: sopts.pr }));
  lv("solar").querySelector(".worth").innerHTML = `${inr(sol.firstYearSaving)} saved in year one · cost ${inr(sol.capex)} · ` +
    (sol.paybackYears ? `pays back in ${sol.paybackYears} years` : `does not pay back in 25 years`) +
    `<br><small>${sol.specificYield} kWh per kWp a year; ${sol.spilledKWh.toLocaleString("en-IN")} kWh a year made when you are not using it.</small>`;

  const recurring = (cd.applies ? cd.saving : 0) + pf.saving + tod.saving;
  const base = annualCost(clean, start);
  $("#nocapex").textContent = `${inr(recurring)} (${(recurring / base * 100).toFixed(1)}%)`;
  $("#solarnpv").textContent = inr(sol.npv);
}

$("#srclist").innerHTML = [
  ...Object.values(SOURCES),
  "NASA POWER Climatology API v2.10.2, all-sky surface irradiance, Kalyan (19.24 N, 73.13 E), 2001–2025",
  "MSEDCL sample bills: mahadiscom.in (HT-IA Dec 2025, LT-V(B) Nov 2025)",
  "Installed cost default: GreenTechLead, 25 Oct 2026 (₹40–60 lakh per 100 kW C&I rooftop)",
  "Grid support charge default: The Hitavada, 28 Mar 2026 (₹1.42 HT, ₹1.96 LT, reported)",
].map((s) => `<li>${s}</li>`).join("");

form.addEventListener("input", (e) => { if (e.target.name === "toseArea") toseOverride = null; render(false); });
document.querySelectorAll(".lever input").forEach((el) => el.addEventListener("input", () => render(false)));
$("[name=fy]").addEventListener("change", () => render(true));
$("#bestsize").addEventListener("click", () => render(true));
document.querySelectorAll("[data-sample]").forEach((b) => b.addEventListener("click", () => loadSample(b.dataset.sample)));
loadSample("ht");
