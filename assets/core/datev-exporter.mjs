/**
 * Deterministic 100% Isomorphic German DATEV Buchungsstapel (EXTF v700, Category 21) CSV Exporter.
 *
 * Supports SKR03 and SKR04 standard account mappings for both:
 *  - Validated EU E-Invoices (AP / AR ledger rows with automatic BU-Schluessel 9 / 8 / 94)
 *  - Reconciled CAMT.053 & SWIFT MT940 bank statements
 * Zero floating-point operations: uses BigInt minor-unit helpers from money.mjs.
 */

import { parseMinorUnits, formatCents } from './money.mjs';
import { neutralizeFormulaInjection } from './exporters.mjs';

const DATEV_COLUMNS = Object.freeze([
  'Umsatz (ohne Soll/Haben-Kz)',
  'Soll/Haben-Kennzeichen',
  'WKZ Umsatz',
  'Kurs',
  'Basis-Umsatz',
  'WKZ Basis-Umsatz',
  'Konto',
  'Gegenkonto (ohne BU-Schluessel)',
  'BU-Schluessel',
  'Belegdatum',
  'Belegfeld 1',
  'Belegfeld 2',
  'Skonto',
  'Buchungstext'
]);

const CHART_DEFAULTS = Object.freeze({
  SKR03: {
    expenseStandard19: '3400',
    expenseReduced7: '3300',
    expenseTaxFree: '3200',
    expenseEuReverseCharge: '3425',
    revenueStandard19: '8400',
    revenueReduced7: '8300',
    bankAccount: '1200',
    transitSuspense: '1360',
    creditorAccount: '70000',
    debtorAccount: '10000'
  },
  SKR04: {
    expenseStandard19: '5400',
    expenseReduced7: '5300',
    expenseTaxFree: '5200',
    expenseEuReverseCharge: '5425',
    revenueStandard19: '4400',
    revenueReduced7: '4300',
    bankAccount: '1800',
    transitSuspense: '1460',
    creditorAccount: '70000',
    debtorAccount: '10000'
  }
});

export function formatDatevDecimal(rawAmount) {
  const cents = typeof rawAmount === 'bigint'
    ? rawAmount
    : parseMinorUnits(String(rawAmount ?? '0'), 2, { allowRoundHalfUp: true });
  const absCents = cents < 0n ? -cents : cents;
  return formatCents(absCents, { decimalSeparator: ',' });
}

export function formatDatevBelegdatum(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!m) return '0101';
  return `${m[3]}${m[2]}`;
}

function sanitizeDatevText(raw, maxLen = 60) {
  const safe = neutralizeFormulaInjection(String(raw ?? ''))
    .replace(/[\r\n;]+/g, ' ')
    .replace(/"/g, '""')
    .replace(/\s+/g, ' ')
    .trim();
  return safe.slice(0, maxLen);
}

function sanitizeBelegfeld(raw, maxLen = 36) {
  return String(raw ?? '')
    .replace(/[^A-Za-z0-9\-_/.]/g, '')
    .slice(0, maxLen);
}

function escapeDatevCell(val, quoteText = false) {
  if (val === null || val === undefined || val === '') return quoteText ? '""' : '';
  const str = String(val);
  if (quoteText) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function resolveBuKeyAndAccount(invoice, chartSpec, ledgerDirection) {
  const rateStr = String(invoice.taxSubtotals?.[0]?.rate ?? invoice.lines?.[0]?.vatRate ?? '19');
  const rateMinor = parseMinorUnits(rateStr, 2, { allowRoundHalfUp: true });
  const primaryCat = String(invoice.taxSubtotals?.[0]?.categoryCode || invoice.lines?.[0]?.vatCategory || 'S').toUpperCase();

  if (ledgerDirection === 'AR') {
    if (rateMinor >= 1500n) return { buKey: '', account: chartSpec.revenueStandard19 };
    return { buKey: '', account: chartSpec.revenueReduced7 };
  }

  if (
    primaryCat === 'AE' ||
    (invoice.seller?.countryCode && invoice.buyer?.countryCode && invoice.seller.countryCode !== invoice.buyer.countryCode && rateMinor === 0n)
  ) {
    return { buKey: '94', account: chartSpec.expenseEuReverseCharge };
  }
  if (rateMinor >= 1500n) {
    return { buKey: '9', account: chartSpec.expenseStandard19 };
  }
  if (rateMinor > 0n) {
    return { buKey: '8', account: chartSpec.expenseReduced7 };
  }
  return { buKey: '', account: chartSpec.expenseTaxFree };
}

export function invoicesToDatevRows(invoices, options = {}) {
  const chartName = String(options.chartOfAccounts || 'SKR03').toUpperCase() === 'SKR04' ? 'SKR04' : 'SKR03';
  const chartSpec = CHART_DEFAULTS[chartName];
  const ledgerDirection = String(options.ledgerDirection || 'AP').toUpperCase() === 'AR' ? 'AR' : 'AP';
  const rows = [];

  for (const inv of invoices || []) {
    const grossCents = parseMinorUnits(inv.totals?.payableAmount || inv.totals?.taxInclusiveAmount || '0', 2, { allowRoundHalfUp: true });
    if (grossCents === 0n) continue;
    const isCreditNote = inv.documentType === 'CREDIT_NOTE' || grossCents < 0n;
    const { buKey, account } = resolveBuKeyAndAccount(inv, chartSpec, ledgerDirection);
    const sollHaben = isCreditNote ? 'H' : 'S';
    const konto = ledgerDirection === 'AR' ? (options.debtorAccount || chartSpec.debtorAccount) : account;
    const gegenkonto = ledgerDirection === 'AR' ? account : (options.creditorAccount || chartSpec.creditorAccount);
    const partyLabel = ledgerDirection === 'AR' ? (inv.buyer?.name || 'Customer') : (inv.seller?.name || 'Supplier');
    const dueCompact = inv.dueDate ? formatDatevBelegdatum(inv.dueDate) + inv.dueDate.slice(2, 4) : '';

    rows.push({
      umsatz: formatDatevDecimal(grossCents < 0n ? -grossCents : grossCents),
      sollHaben,
      wkz: (inv.currency || 'EUR').toUpperCase().slice(0, 3),
      konto: String(konto),
      gegenkonto: String(gegenkonto),
      buKey,
      belegdatum: formatDatevBelegdatum(inv.issueDate),
      belegfeld1: sanitizeBelegfeld(inv.invoiceNumber || ''),
      belegfeld2: sanitizeBelegfeld(dueCompact, 12),
      buchungstext: sanitizeDatevText(`${partyLabel} ${inv.invoiceNumber || ''}`.trim(), 60),
      issueDate: inv.issueDate || ''
    });
  }

  return rows;
}

export function statementTransactionsToDatevRows(statements, options = {}) {
  const chartName = String(options.chartOfAccounts || 'SKR03').toUpperCase() === 'SKR04' ? 'SKR04' : 'SKR03';
  const chartSpec = CHART_DEFAULTS[chartName];
  const bankAccount = String(options.bankAccount || chartSpec.bankAccount);
  const suspenseAccount = String(options.suspenseAccount || chartSpec.transitSuspense);
  const rows = [];

  for (const stmt of statements || []) {
    for (const tx of stmt.transactions || []) {
      const absCents = parseMinorUnits(tx.amount || '0', 2, { allowRoundHalfUp: true });
      if (absCents === 0n) continue;
      const sollHaben = tx.direction === 'CREDIT' ? 'S' : 'H';
      const bookingDate = tx.bookingDate || tx.valueDate || stmt.closingDate || '';
      const textParts = [tx.counterpartyName, tx.remittanceInfo].filter(Boolean).join(' - ');

      rows.push({
        umsatz: formatDatevDecimal(absCents),
        sollHaben,
        wkz: (tx.currency || stmt.currency || 'EUR').toUpperCase().slice(0, 3),
        konto: bankAccount,
        gegenkonto: suspenseAccount,
        buKey: '',
        belegdatum: formatDatevBelegdatum(bookingDate),
        belegfeld1: sanitizeBelegfeld(tx.endToEndId || tx.bankReference || `${stmt.statementId}-${tx.sequence}`),
        belegfeld2: '',
        buchungstext: sanitizeDatevText(textParts || `Bank ${tx.direction}`, 60),
        issueDate: bookingDate
      });
    }
  }
  return rows;
}

export function buildDatevBuchungsstapelCsv(rows, options = {}) {
  const chartName = String(options.chartOfAccounts || 'SKR03').toUpperCase() === 'SKR04' ? 'SKR04' : 'SKR03';
  const skrCode = chartName === 'SKR04' ? '04' : '03';
  const consultantNumber = String(options.consultantNumber || '1001').replace(/\D/g, '') || '1001';
  const clientNumber = String(options.clientNumber || '10001').replace(/\D/g, '') || '10001';

  const validDates = (rows || [])
    .map((r) => r.issueDate)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')))
    .sort();
  const yearStr = validDates[0] ? validDates[0].slice(0, 4) : String(options.fiscalYear || new Date().getUTCFullYear());
  const dateFrom = validDates[0] ? validDates[0].replace(/-/g, '') : `${yearStr}0101`;
  const dateTo = validDates.length > 0 ? validDates[validDates.length - 1].replace(/-/g, '') : `${yearStr}1231`;
  const fiscalStart = `${yearStr}0101`;

  const metaRow = [
    '"EXTF"',
    '700',
    '21',
    '"Buchungsstapel"',
    '13',
    '""',
    '""',
    '""',
    '"LocalStatementConverter"',
    '""',
    consultantNumber,
    clientNumber,
    fiscalStart,
    '4',
    dateFrom,
    dateTo,
    `"${sanitizeDatevText(options.batchLabel || 'Local B2B Export', 30)}"`,
    '""',
    '1',
    '0',
    '0',
    `"${(options.currency || 'EUR').toUpperCase().slice(0, 3)}"`,
    '""',
    '""',
    '""',
    '""',
    `"${skrCode}"`
  ].join(';');

  const headerRow = DATEV_COLUMNS.join(';');
  const dataLines = (rows || []).map((r) => [
    escapeDatevCell(r.umsatz, false),
    escapeDatevCell(r.sollHaben || 'S', true),
    escapeDatevCell(r.wkz || 'EUR', true),
    '',
    '',
    '',
    escapeDatevCell(r.konto, false),
    escapeDatevCell(r.gegenkonto, false),
    escapeDatevCell(r.buKey || '', true),
    escapeDatevCell(r.belegdatum || '0101', false),
    escapeDatevCell(r.belegfeld1 || '', true),
    escapeDatevCell(r.belegfeld2 || '', true),
    '',
    escapeDatevCell(r.buchungstext || '', true)
  ].join(';'));

  return `${[metaRow, headerRow, ...dataLines].join('\r\n')}\r\n`;
}
