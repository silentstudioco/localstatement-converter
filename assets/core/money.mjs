/**
 * Exact decimal, micro-unit, and currency arithmetic using BigInt.
 * Zero floating-point operations (no Number/parseFloat) are used for money parsing,
 * summation, VAT calculation, or opening/closing balance reconciliation.
 */

export const INTERNAL_DECIMALS = 6;
export const INTERNAL_SCALE = 1_000_000n;
export const CENTS_SCALE = 100n;
const MICRO_PER_CENT = 10_000n;

const CURRENCY_DECIMALS = Object.freeze({
  BHD: 3,
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  IQD: 3,
  ISK: 0,
  JOD: 3,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  PYG: 0,
  RWF: 0,
  TND: 3,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0
});

const DECIMAL_PATTERN = /^([+-])?(\d+)(?:[.,](\d*))?$/;

export function getCurrencyDecimals(currencyCode) {
  const code = String(currencyCode || 'EUR').trim().toUpperCase();
  if (Object.prototype.hasOwnProperty.call(CURRENCY_DECIMALS, code)) {
    return CURRENCY_DECIMALS[code];
  }
  return 2;
}

/**
 * Parses a decimal string into exact scaled BigInt minor units.
 * Rejects extra fractional digits unless allowRoundHalfUp is explicitly enabled,
 * preventing silent loss of sub-cent precision in bank statements.
 */
export function parseMinorUnits(raw, scaleDecimals = 2, { allowRoundHalfUp = false } = {}) {
  if (typeof raw === 'bigint') return raw;
  if (typeof raw === 'number') {
    throw new Error('Floating-point numbers are forbidden for monetary values; pass string or BigInt');
  }
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Empty monetary value');
  }
  if (/[.,].*[.,]/.test(cleaned)) {
    throw new Error(`Ambiguous separators in monetary value: "${cleaned.slice(0, 40)}"`);
  }
  const match = DECIMAL_PATTERN.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid monetary format: "${String(raw).slice(0, 40)}"`);
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2]);
  const fracRaw = match[3] || '';
  const factor = 10n ** BigInt(scaleDecimals);

  if (scaleDecimals === 0) {
    if (fracRaw && !/^0+$/.test(fracRaw)) {
      if (!allowRoundHalfUp) {
        throw new Error(`Unexpected fractional digits for 0-decimal currency: "${cleaned}"`);
      }
      const roundUp = fracRaw[0] >= '5' ? 1n : 0n;
      return sign * (whole + roundUp);
    }
    return sign * whole;
  }

  if (fracRaw.length <= scaleDecimals) {
    const padded = fracRaw.padEnd(scaleDecimals, '0');
    const frac = padded ? BigInt(padded) : 0n;
    return sign * (whole * factor + frac);
  }

  const extra = fracRaw.slice(scaleDecimals);
  if (/^0+$/.test(extra)) {
    const head = fracRaw.slice(0, scaleDecimals);
    return sign * (whole * factor + BigInt(head));
  }

  if (!allowRoundHalfUp) {
    throw new Error(`Monetary value exceeds ${scaleDecimals} decimal places: "${cleaned}"`);
  }

  const head = fracRaw.slice(0, scaleDecimals);
  let absVal = whole * factor + BigInt(head || '0');
  if (fracRaw[scaleDecimals] >= '5') {
    absVal += 1n;
  }
  return sign * absVal;
}

export function parseScaledBigInt(raw, scaleDecimals = INTERNAL_DECIMALS) {
  return parseMinorUnits(raw, scaleDecimals, { allowRoundHalfUp: true });
}

export function roundMicroToCents(microValue) {
  const val = BigInt(microValue);
  const sign = val < 0n ? -1n : 1n;
  const abs = val < 0n ? -val : val;
  const cents = abs / MICRO_PER_CENT;
  const rem = abs % MICRO_PER_CENT;
  const rounded = rem >= 5_000n ? cents + 1n : cents;
  return sign * rounded;
}

export function formatMinorUnits(minorValue, scaleDecimals = 2, { decimalSeparator = '.' } = {}) {
  const val = BigInt(minorValue);
  const sign = val < 0n ? '-' : '';
  const abs = val < 0n ? -val : val;
  if (scaleDecimals <= 0) {
    return `${sign}${abs.toString()}`;
  }
  const factor = 10n ** BigInt(scaleDecimals);
  const whole = abs / factor;
  const frac = (abs % factor).toString().padStart(scaleDecimals, '0');
  return `${sign}${whole.toString()}${decimalSeparator}${frac}`;
}

export function formatCents(cents, options = {}) {
  return formatMinorUnits(cents, 2, options);
}

export function formatMicroTrimmed(microValue, minDecimals = 2) {
  const full = formatMinorUnits(microValue, INTERNAL_DECIMALS);
  const [whole, frac = ''] = full.split('.');
  let trimmed = frac.replace(/0+$/, '');
  if (trimmed.length < minDecimals) {
    trimmed = trimmed.padEnd(minDecimals, '0');
  }
  return trimmed.length > 0 ? `${whole}.${trimmed}` : whole;
}

export function multiplyMicro(amountMicro, qtyMicro) {
  const product = BigInt(amountMicro) * BigInt(qtyMicro);
  const sign = product < 0n ? -1n : 1n;
  const abs = product < 0n ? -product : product;
  const quot = abs / INTERNAL_SCALE;
  const rem = abs % INTERNAL_SCALE;
  return sign * (rem >= 500_000n ? quot + 1n : quot);
}

export function calculatePercentCents(baseCents, rateMicro) {
  const divisor = 100n * INTERNAL_SCALE;
  const product = BigInt(baseCents) * BigInt(rateMicro);
  const sign = product < 0n ? -1n : 1n;
  const abs = product < 0n ? -product : product;
  const quot = abs / divisor;
  const rem = abs % divisor;
  return sign * (rem >= divisor / 2n ? quot + 1n : quot);
}

export function reconcileBalances(openingMinor, totalCreditsMinor, totalDebitsMinor, closingMinor) {
  const computedClosingMinor = BigInt(openingMinor) + BigInt(totalCreditsMinor) - BigInt(totalDebitsMinor);
  const declaredClosingMinor = closingMinor === null || closingMinor === undefined
    ? computedClosingMinor
    : BigInt(closingMinor);
  const differenceMinor = declaredClosingMinor - computedClosingMinor;
  const hasDeclaredBounds = closingMinor !== null && closingMinor !== undefined;
  return {
    computedClosingMinor,
    declaredClosingMinor,
    differenceMinor,
    reconciled: hasDeclaredBounds && differenceMinor === 0n
  };
}

export function validateIbanChecksum(rawIban) {
  const iban = String(rawIban || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) {
    return { valid: false, normalized: iban, reason: 'Invalid IBAN length or character set' };
  }
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let numeric = '';
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      numeric += String(code - 55);
    } else {
      numeric += ch;
    }
  }
  const mod = BigInt(numeric) % 97n;
  return {
    valid: mod === 1n,
    normalized: iban,
    countryCode: iban.slice(0, 2),
    reason: mod === 1n ? null : 'IBAN MOD-97 checksum mismatch'
  };
}

const EU_VAT_PATTERNS = Object.freeze({
  AT: /^ATU\d{8}$/,
  BE: /^BE[01]\d{9}$/,
  BG: /^BG\d{9,10}$/,
  CY: /^CY\d{8}[A-Z]$/,
  CZ: /^CZ\d{8,10}$/,
  DE: /^DE\d{9}$/,
  DK: /^DK\d{8}$/,
  EE: /^EE\d{9}$/,
  EL: /^EL\d{9}$/,
  ES: /^ES[A-Z0-9]\d{7}[A-Z0-9]$/,
  FI: /^FI\d{8}$/,
  FR: /^FR[A-HJ-NP-Z0-9]{2}\d{9}$/,
  HR: /^HR\d{11}$/,
  HU: /^HU\d{8}$/,
  IE: /^IE\d{7}[A-Z]{1,2}$|^IE\d[A-Z+*]\d{5}[A-Z]$/,
  IT: /^IT\d{11}$/,
  LT: /^LT(\d{9}|\d{12})$/,
  LU: /^LU\d{8}$/,
  LV: /^LV\d{11}$/,
  MT: /^MT\d{8}$/,
  NL: /^NL\d{9}B\d{2}$/,
  PL: /^PL\d{10}$/,
  PT: /^PT\d{9}$/,
  RO: /^RO\d{2,10}$/,
  SE: /^SE\d{12}$/,
  SI: /^SI\d{8}$/,
  SK: /^SK\d{10}$/,
  CHE: /^CHE\d{9}(MWST|TVA|IVA)?$/
});

export function validateEuVatFormat(rawVat) {
  const normalized = String(rawVat || '')
    .toUpperCase()
    .replace(/[\s.\-/]/g, '');
  if (!normalized) {
    return { valid: false, normalized: '', countryPrefix: null, reason: 'Empty VAT ID' };
  }
  const prefix3 = normalized.slice(0, 3);
  if (prefix3 === 'CHE') {
    const ok = EU_VAT_PATTERNS.CHE.test(normalized);
    return { valid: ok, normalized, countryPrefix: 'CHE', reason: ok ? null : 'Invalid Swiss UID/MWST format' };
  }
  const prefix = normalized.slice(0, 2);
  const pattern = EU_VAT_PATTERNS[prefix];
  if (!pattern) {
    return { valid: false, normalized, countryPrefix: prefix, reason: `Unsupported or unknown VAT prefix: ${prefix}` };
  }
  if (!pattern.test(normalized)) {
    return { valid: false, normalized, countryPrefix: prefix, reason: `Does not match ${prefix} VAT syntax` };
  }
  if (prefix === 'DE') {
    const digits = normalized.slice(2).split('').map((d) => d.charCodeAt(0) - 48);
    let product = 10;
    for (let i = 0; i < 8; i++) {
      let sum = (digits[i] + product) % 10;
      if (sum === 0) sum = 10;
      product = (2 * sum) % 11;
    }
    const checkDigit = (11 - product) % 10;
    if (checkDigit !== digits[8]) {
      return { valid: false, normalized, countryPrefix: 'DE', reason: 'German USt-IdNr check digit mismatch' };
    }
  }
  return { valid: true, normalized, countryPrefix: prefix, reason: null };
}
