# Wattbill

[![CI](https://github.com/atharvalovekar/wattbill/actions/workflows/ci.yml/badge.svg)](https://github.com/atharvalovekar/wattbill/actions/workflows/ci.yml)

**Live demo:** https://atharvalovekar.github.io/wattbill/

JavaScript (ES modules, no framework) · Node test runner · static site on GitHub Pages

**Find where a Maharashtra factory, shop or hospital overpays on its MSEDCL power bill, and price each fix.**

MSEDCL bills industrial and commercial connections on kVAh, with a demand charge that never drops below a share of the contract demand, and, since July 2025, time-of-day rates that add 25% to the energy charge from 17:00 to midnight and take 15–30% off from 09:00 to 17:00 (MERC Case No. 75 of 2025). Most small plants never re-check their contract demand or power factor, and solar sellers quote savings without looking at the bill. Wattbill rebuilds the bill from the tariff order and works out, in rupees, what each change is worth.

## What it does

1. **Rebuilds the bill** line by line: demand (with the 75% HT / 40% LT contract-demand floor), energy, wheeling, time of day, fuel adjustment, electricity duty and tax on sale.
2. **Shows the leaks:** demand paid for but not used, reactive power billed as energy, evening-peak surcharge, and the cross-subsidy surcharge that open access would still pay.
3. **Prices four fixes over the next 12 months,** at the tariff MERC has approved for each month:
   - right-size contract demand from the 12-month high,
   - raise power factor,
   - move part of the evening-peak load into solar hours,
   - rooftop solar sized to solar-hour use, with payback and 25-year NPV, using NASA POWER sunshine data.

## Checked against real bills

`npm test` recomputes two bills that MSEDCL itself publishes as samples and compares every line:

| Sample bill (mahadiscom.in) | Printed | Wattbill |
|---|---|---|
| HT-IA industry, Dec 2025 (280 kVA contract, 21,121 kVAh) | ₹3,54,798.96 | ₹3,54,798.96 (every line equal) |
| LT-V(B) industry, Nov 2025 | ₹10,240 (rounded) | ₹10,240 (rounded) |

## Case study (`npm run benchmark`, results/case-study.json)

The same HT bill, priced for April 2026 to March 2027, assuming every month looks like December:

| Fix | Saving a year |
|---|---|
| Contract demand 280 → 140 kVA (12-month high 127 kVA + 10%) | ₹7,29,495 |
| Power factor 0.953 → 0.99 | ₹95,786 |
| Move 20% of peak use into solar hours | ₹66,515 |
| **Total without any purchase** | **₹8,91,796 (20.3% of ₹43.9 lakh)** |
| Rooftop solar, best size 65 kWp at ₹50,000/kWp | ₹6,12,434 in year one, 5.4-year payback, NPV ₹21.1 lakh |

The solar yield works out to 1,412 kWh per kWp a year from NASA's 2001–2025 average for Kalyan at a 0.75 performance ratio, inside the 1,300–1,500 range installers quote.

## Run it

```bash
npm test              # 9 tests, no dependencies
npm run benchmark     # writes results/case-study.json
npm run build         # copies site, engine and data into dist/ for static hosting
npx serve dist        # or any static server
```

## Sources

Every tariff number is in `src/tariffs.js` with its source:

- Rates, FY 2025-26 to 2029-30: MERC Order, Case No. 75 of 2025, 25 March 2026, Annexure II.
- Time-of-day slots and rebates: same order, para 18.13 and Table 8; peak rate for industrial and commercial categories from the 25 June 2025 review order, para 35.12.
- Cross-subsidy surcharge: same order, Annexure III.
- Electricity duty 7.5% (industrial): MSEDCL Commercial Circular 329. Tax on sale 27.90 / 28.94 paise: Commercial Circular 354.
- Sunshine: NASA POWER Climatology API, 19.24 N 73.13 E (`data/`).
- Solar cost default (₹40–60 lakh per 100 kW): GreenTechLead, Oct 2026. Grid support charge default (₹1.42 HT): reported by The Hitavada, 28 Mar 2026.

## Limits

- MSEDCL only; other Maharashtra licensees and other states are not loaded.
- Open access is shown as its cross-subsidy surcharge, not a full landed price.
- Solar exports are valued at zero, so solar savings are on the cautious side.
- Load factor incentive, prompt payment discount and arrears are not modelled.
- Planning estimates, not advice. Check any change with MSEDCL before applying it.
