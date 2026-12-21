/**
 * Region tax-rate configuration.
 *
 * Rates are stored in basis points (bps) where 10 000 bps = 100 %.
 * All entries use ISO 3166-1 alpha-2 country codes as keys.
 *
 * Adding a new region
 * ───────────────────
 * 1. Add a key to TAX_RATES with the country code and bps rate.
 * 2. If the jurisdiction levies a different rate on digital goods/services,
 *    add a "digital" sub-key (future extension; not consumed yet).
 * 3. Update EXEMPT_BUYER_TYPES if that region has specific institutional
 *    exemption categories.
 *
 * Sources (retrieved 2026-11; always verify before a production rate change):
 *   EU VAT rates   – https://taxation-customs.ec.europa.eu/vat-rates_en
 *   US sales tax   – state average; individual state rules not modelled here
 *   Others         – local tax authority publications
 *
 * MAX_TAX_RATE_BPS caps the highest rate accepted by isValidTaxRate().
 * It is intentionally set above the highest known rate (HU 27 %) to leave
 * headroom, while still blocking clearly erroneous values.
 */

export const MAX_TAX_RATE_BPS = 3500; // 35 % hard ceiling

/**
 * Default fallback rate for unknown regions: 0 bps (no tax applied).
 * #304: rates now live in this versioned table instead of 34 per-country
 * NEXT_PUBLIC_TAX_BPS_XX env vars. A single optional override,
 * NEXT_PUBLIC_DEFAULT_TAX_BPS, still tunes the catch-all rate; per-country
 * overrides are intentionally gone so adding a jurisdiction is a one-file
 * table edit plus a version bump, with no env or build matrix change.
 */
export const TAX_RATES_VERSION = 2;

export const DEFAULT_REGION_CODE = 'DEFAULT';

function defaultTaxRateBps() {
  const override = Number(process.env.NEXT_PUBLIC_DEFAULT_TAX_BPS);
  return Number.isFinite(override) && override >= 0 ? override : 0;
}
export const TAX_RATES = {
  // Americas
  US: 800,    // 8 % average sales tax
  CA: 500,    // 5 % federal GST
  MX: 1600,   // 16 % IVA
  BR: 1700,   // 17 % avg ICMS
  // Europe
  GB: 2000, DE: 1900, FR: 2000, IT: 2200, ES: 2100,
  NL: 2100, BE: 2100, AT: 2000, CH: 810,  SE: 2500,
  NO: 2500, DK: 2500, PL: 2300, CZ: 2100, HU: 2700,
  RO: 1900, BG: 2000, GR: 2400, PT: 2300, FI: 2400,
  IE: 2300, LU: 1700, SK: 2000, SI: 2200, EE: 2200,
  LV: 2100, LT: 2100, CY: 1900, MT: 1800,
  // Asia-Pacific
  AU: 1000,   // 10 % GST
  JP: 1000,   // 10 % consumption tax
  IN: 1800,   // 18 % GST
  // Catch-all — resolved via defaultTaxRateBps() (0 bps unless overridden)
  [DEFAULT_REGION_CODE]: defaultTaxRateBps(),
};

/**
 * Buyer types that are unconditionally exempt from tax in all regions.
 * Extend this list when new institutional categories are onboarded.
 *
 * The checkout API forwards `buyerType` from the authenticated user profile.
 * Any value present here causes `estimateTax` to return a 0-rate result with
 * `exempt: true` in the response, regardless of the region's configured rate.
 *
 * Values are matched case-insensitively.
 */
export const EXEMPT_BUYER_TYPES = [
  'university',
  'school',
  'nonprofit',
  'government',
  'charity',
  'research_institution',
];

/**
 * Returns true when the given buyer type qualifies for a tax exemption.
 * @param {string|undefined} buyerType
 */
export function isTaxExempt(buyerType) {
  if (!buyerType) return false;
  const normalized = String(buyerType).toLowerCase().trim();
  return EXEMPT_BUYER_TYPES.some((t) => t === normalized);
}

/**
 * Look up the configured rate for an ISO country code.
 * Unknown codes fall back to DEFAULT (0 bps unless env overrides it).
 * @param {string} countryCode
 * @returns {number} bps
 */
export function getTaxRateBps(countryCode) {
  const key = String(countryCode ?? '').toUpperCase().trim() || DEFAULT_REGION_CODE;
  const rate = TAX_RATES[key] ?? TAX_RATES[DEFAULT_REGION_CODE] ?? 0;
  return Number.isFinite(rate) && rate >= 0 ? rate : 0;
}
