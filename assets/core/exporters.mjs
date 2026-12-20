/**
 * Formula-injection-safe CSV and multi-sheet OpenXML (.xlsx) exporters
 * for both Bank Statements (CAMT.053 / MT940) and EU E-Invoices (EN 16931).
 * 100% isomorphic (Browser, Web Worker, Node 22+) - uses createZipBytes from zip-safe.mjs.
 */

import { createZipBytes } from './zip-safe.mjs';
import { renderStatementsPdfBytes, renderBatchPdfBytes } from './pdf-renderer.mjs';

export const LEGAL_DISCLAIMER =
  'Technical data format conversion and mathematical control-balance / EN 16931 check only. Does not replace statutory accounting, tax, or legal audit.';

const FORMULA_PREFIX_RE = /^[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/;
const SAFE_SIGNED_NUMBER_RE = /^[-]?\d+(?:\.\d+)?$/;

/**
 * Neutralizes spreadsheet formula injection (CSV / Excel DDE / formula prefixes).
 * Prepends a single quote if raw or left-trimmed text starts with =, +, -, @, TAB, CR, LF, or fullwidth equivalents.
 */
export function neutralizeFormulaInjection(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (!str) return '';
  const trimmedLeft = str.replace(/^[\s\u0000-\u001F\uFEFF]+/, '');
  if (FORMULA_PREFIX_RE.test(str) || FORMULA_PREFIX_RE.test(trimmedLeft)) {
    return `'${str}`;
  }
  return str;
}

export const COLUMN_TEMPLATES = Object.freeze({
  STANDARD: {
    id: 'STANDARD',
    label: 'Standard EU Accounting (CSV / XLSX)',
    proOnly: false,
    delimiter: ',',
    decimalSeparator: '.',
    columns: [
      { key: 'statementId', header: 'Statement ID', width: 18 },
      { key: 'accountIban', header: 'Account IBAN', width: 26 },
      { key: 'bookingDate', header: 'Booking Date', width: 14 },
      { key: 'valueDate', header: 'Value Date', width: 14 },
      { key: 'direction', header: 'Direction', width: 11 },
      { key: 'signedAmount', header: 'Signed Amount', numeric: true, width: 15 },
      { key: 'amount', header: 'Absolute Amount', numeric: true, width: 15 },
      { key: 'currency', header: 'Currency', width: 10 },
      { key: 'counterpartyName', header: 'Counterparty Name', width: 28 },
      { key: 'counterpartyIban', header: 'Counterparty IBAN', width: 26 },
      { key: 'endToEndId', header: 'EndToEnd ID', width: 22 },
      { key: 'structuredReference', header: 'Structured Ref', width: 20 },
      { key: 'bankReference', header: 'Bank Reference', width: 20 },
      { key: 'remittanceInfo', header: 'Remittance Info', width: 44 }
    ]
  },
  DATEV: {
    id: 'DATEV',
    label: 'DATEV Bank Import Preset (DE ;)',
    proOnly: true,
    delimiter: ';',
    decimalSeparator: ',',
    columns: [
      { key: 'bookingDate', header: 'Buchungstag', width: 14 },
      { key: 'valueDate', header: 'Valutadatum', width: 14 },
      { key: 'signedAmount', header: 'Umsatz', numeric: true, width: 15 },
      { key: 'direction', header: 'Soll/Haben', width: 12 },
      { key: 'currency', header: 'WKZ', width: 8 },
      { key: 'counterpartyName', header: 'Auftraggeber/Empfaenger', width: 28 },
      { key: 'counterpartyIban', header: 'Kontonummer/IBAN', width: 26 },
      { key: 'counterpartyBic', header: 'BIC', width: 14 },
      { key: 'remittanceInfo', header: 'Verwendungszweck', width: 44 },
      { key: 'endToEndId', header: 'EndToEnd-ID', width: 22 }
    ]
  },
  DATEV_EXTF: {
    id: 'DATEV_EXTF',
    label: 'DATEV Buchungsstapel EXTF v700 SKR03 (PRO)',
    proOnly: true,
    delimiter: ';',
    decimalSeparator: ',',
    columns: [
      { key: 'bookingDate', header: 'Buchungstag', width: 14 },
      { key: 'valueDate', header: 'Valutadatum', width: 14 },
      { key: 'signedAmount', header: 'Umsatz', numeric: true, width: 15 },
      { key: 'direction', header: 'Soll/Haben', width: 12 },
      { key: 'currency', header: 'WKZ', width: 8 },
      { key: 'counterpartyName', header: 'Auftraggeber/Empfaenger', width: 28 },
      { key: 'counterpartyIban', header: 'Kontonummer/IBAN', width: 26 },
      { key: 'remittanceInfo', header: 'Verwendungszweck', width: 44 },
      { key: 'endToEndId', header: 'Belegfeld1', width: 22 }
    ]
  },
  LEXOFFICE: {
    id: 'LEXOFFICE',
    label: 'Lexoffice / SevDesk CSV Preset (DE ;)',
    proOnly: true,
    delimiter: ';',
    decimalSeparator: ',',
    columns: [
      { key: 'bookingDate', header: 'Buchungsdatum', width: 14 },
      { key: 'valueDate', header: 'Wertstellungsdatum', width: 16 },
      { key: 'counterpartyName', header: 'Empfaenger/Auftraggeber', width: 28 },
      { key: 'counterpartyIban', header: 'IBAN', width: 26 },
      { key: 'remittanceInfo', header: 'Verwendungszweck', width: 44 },
      { key: 'signedAmount', header: 'Betrag', numeric: true, width: 15 },
      { key: 'currency', header: 'Waehrung', width: 10 }
    ]
  },
  RIVILE: {
    id: 'RIVILE',
    label: 'Rivile / Finvalda Baltic Preset (LT ;)',
    proOnly: true,
    delimiter: ';',
    decimalSeparator: '.',
    columns: [
      { key: 'bookingDate', header: 'Operacijos data', width: 15 },
      { key: 'accountIban', header: 'Saskaitos IBAN', width: 26 },
      { key: 'direction', header: 'Tipas', width: 10 },
      { key: 'amount', header: 'Suma', numeric: true, width: 14 },
      { key: 'signedAmount', header: 'Suma su zenklu', numeric: true, width: 15 },
      { key: 'currency', header: 'Valiuta', width: 10 },
      { key: 'counterpartyName', header: 'Kontrahentas', width: 28 },
      { key: 'counterpartyIban', header: 'Kontrahento IBAN', width: 26 },
      { key: 'structuredReference', header: 'Imokos kodas', width: 18 },
      { key: 'endToEndId', header: 'Dokumento Nr', width: 22 },
      { key: 'remittanceInfo', header: 'Mokejimo paskirtis', width: 44 }
    ]
  }
});

export const STATEMENT_SUMMARY_COLUMNS = Object.freeze([
  { key: 'sourceFile', header: 'Source File', width: 24 },
  { key: 'statementId', header: 'Statement ID', width: 20 },
  { key: 'schemaVersion', header: 'Format / Schema', width: 20 },
  { key: 'accountIban', header: 'Account IBAN', width: 26 },
  { key: 'accountIbanValid', header: 'IBAN Checksum OK', width: 16 },
  { key: 'currency', header: 'Currency', width: 10 },
  { key: 'openingDate', header: 'Opening Date', width: 14 },
  { key: 'openingBalance', header: 'Opening Balance', numeric: true, width: 16 },
  { key: 'totalCredits', header: 'Total Credits', numeric: true, width: 16 },
  { key: 'totalDebits', header: 'Total Debits', numeric: true, width: 16 },
  { key: 'closingDate', header: 'Closing Date', width: 14 },
  { key: 'closingBalance', header: 'Declared Closing', numeric: true, width: 16 },
  { key: 'computedClosingBalance', header: 'Computed Closing', numeric: true, width: 16 },
  { key: 'balanceDifference', header: 'Difference', numeric: true, width: 14 },
  { key: 'reconciled', header: 'Reconciled', width: 12 },
  { key: 'transactionCount', header: 'Booked Tx Count', numeric: true, width: 15 },
  { key: 'skippedPendingCount', header: 'Skipped Pending', numeric: true, width: 15 },
  { key: 'warningsText', header: 'Warnings', width: 44 }
]);

export const INVOICE_REGISTER_COLUMNS = Object.freeze([
  { key: 'sourceFile', header: 'Source File', width: 24 },
  { key: 'invoiceNumber', header: 'Invoice Number', width: 18 },
  { key: 'documentType', header: 'Document Type', width: 15 },
  { key: 'syntax', header: 'Standard / Syntax', width: 20 },
  { key: 'issueDate', header: 'Issue Date', width: 14 },
  { key: 'dueDate', header: 'Due Date', width: 14 },
  { key: 'sellerName', header: 'Seller Name', width: 28 },
  { key: 'sellerVatId', header: 'Seller VAT ID', width: 18 },
  { key: 'sellerCountry', header: 'Seller Country', width: 14 },
  { key: 'buyerName', header: 'Buyer Name', width: 28 },
  { key: 'buyerVatId', header: 'Buyer VAT ID', width: 18 },
  { key: 'buyerReference', header: 'Buyer Ref / Leitweg-ID', width: 22 },
  { key: 'taxExclusiveAmount', header: 'Net Amount', numeric: true, width: 15 },
  { key: 'taxAmount', header: 'VAT Amount', numeric: true, width: 15 },
  { key: 'taxInclusiveAmount', header: 'Gross Amount', numeric: true, width: 15 },
  { key: 'payableAmount', header: 'Payable Amount', numeric: true, width: 15 },
  { key: 'currency', header: 'Currency', width: 10 },
  { key: 'primaryVatRate', header: 'Primary VAT %', numeric: true, width: 14 },
  { key: 'payeeIban', header: 'Payee IBAN', width: 26 },
  { key: 'en16931Status', header: 'EN 16931 Status', width: 16 },
  { key: 'issuesText', header: 'Validation Notes', width: 44 }
]);

export const INVOICE_LINE_COLUMNS = Object.freeze([
  { key: 'invoiceNumber', header: 'Invoice Number', width: 18 },
  { key: 'issueDate', header: 'Issue Date', width: 14 },
  { key: 'sellerName', header: 'Seller Name', width: 26 },
  { key: 'lineId', header: 'Line ID', width: 10 },
  { key: 'itemName', header: 'Item / Description', width: 38 },
  { key: 'quantity', header: 'Quantity', numeric: true, width: 12 },
  { key: 'unitCode', header: 'Unit', width: 10 },
  { key: 'unitPrice', header: 'Unit Price', numeric: true, width: 14 },
  { key: 'vatCategory', header: 'VAT Cat', width: 10 },
  { key: 'vatRate', header: 'VAT %', numeric: true, width: 10 },
  { key: 'lineNetAmount', header: 'Line Net Amount', numeric: true, width: 16 },
  { key: 'currency', header: 'Currency', width: 10 }
]);

export function resolveTemplate(templateId = 'STANDARD', customColumns = null) {
  if (templateId === 'CUSTOM' && Array.isArray(customColumns) && customColumns.length > 0) {
    const baseByKey = new Map(COLUMN_TEMPLATES.STANDARD.columns.map((c) => [c.key, c]));
    const cols = customColumns
      .filter((key) => baseByKey.has(key))
      .map((key) => baseByKey.get(key));
    if (cols.length > 0) {
      return {
        id: 'CUSTOM',
        label: 'Custom Column Order',
        proOnly: true,
        delimiter: ',',
        decimalSeparator: '.',
        columns: cols
      };
    }
  }
  return COLUMN_TEMPLATES[templateId] || COLUMN_TEMPLATES.STANDARD;
}

function formatRowForCsv(row, template) {
  if (template.decimalSeparator !== ',') return row;
  const copy = { ...row };
  for (const col of template.columns) {
    if (col.numeric && typeof copy[col.key] === 'string' && SAFE_SIGNED_NUMBER_RE.test(copy[col.key])) {
      copy[col.key] = copy[col.key].replace('.', ',');
    }
  }
  return copy;
}

export function toSafeCsv(columns, rows, { delimiter = ',', decimalSeparator = '.', includeDisclaimerComment = false } = {}) {
  const escapeCsvCell = (raw, isNumeric = false) => {
    if (raw === null || raw === undefined) return '';
    const rawStr = String(raw);
    let str;
    if (isNumeric && /^[-]?\d+(?:[.,]\d+)?$/.test(rawStr)) {
      str = decimalSeparator === ',' ? rawStr.replace('.', ',') : rawStr;
    } else {
      str = neutralizeFormulaInjection(rawStr);
    }
    if (str.includes('"') || str.includes(delimiter) || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const templateObj = { columns, decimalSeparator };
  const lines = [];
  lines.push(columns.map((c) => escapeCsvCell(c.header, false)).join(delimiter));
  for (const row of rows) {
    const formatted = formatRowForCsv(row, templateObj);
    lines.push(columns.map((c) => escapeCsvCell(formatted[c.key], Boolean(c.numeric))).join(delimiter));
  }
  if (includeDisclaimerComment) {
    lines.push(escapeCsvCell(`Note: ${LEGAL_DISCLAIMER}`, false));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function escapeXml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ');
}

function colIndexToLetters(index) {
  let n = index + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function buildWorksheetXml(columns, rows) {
  const xmlRows = [];
  const headerCells = columns.map((col, idx) => {
    const ref = `${colIndexToLetters(idx)}1`;
    const safeHeader = neutralizeFormulaInjection(col.header);
    return `<c r="${ref}" s="1" t="inlineStr"><is><t>${escapeXml(safeHeader)}</t></is></c>`;
  });
  xmlRows.push(`<row r="1">${headerCells.join('')}</row>`);

  for (let r = 0; r < rows.length; r++) {
    const rowNum = r + 2;
    const rowObj = rows[r];
    const cells = [];
    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      const raw = rowObj[col.key];
      if (raw === null || raw === undefined || raw === '') continue;
      const ref = `${colIndexToLetters(c)}${rowNum}`;      const strVal = String(raw);
      if (col.numeric && SAFE_SIGNED_NUMBER_RE.test(strVal)) {
        const isInt = !strVal.includes('.');
        const styleIdx = isInt ? '0' : '2';
        cells.push(`<c r="${ref}" s="${styleIdx}"><v>${escapeXml(strVal)}</v></c>`);
      } else {
        const safeStr = neutralizeFormulaInjection(strVal);
        cells.push(`<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(safeStr)}</t></is></c>`);
      }
    }
    xmlRows.push(`<row r="${rowNum}">${cells.join('')}</row>`);
  }

  const colWidths = columns.map((col, idx) => {
    const width = col.width || Math.max(14, Math.min(44, String(col.header || '').length + 6));
    return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<cols>${colWidths.join('')}</cols>`,
    `<sheetData>${xmlRows.join('')}</sheetData>`,
    '</worksheet>'
  ].join('');
}

export async function buildXlsxBytes(sheets) {
  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new Error('At least one worksheet is required to build an XLSX workbook');
  }

  const usedNames = new Set();
  const safeSheets = sheets.map((sheet, idx) => {
    const base = String(sheet.name || `Sheet${idx + 1}`)
      .replace(/[\\/?*\[\]:]/g, ' ')
      .trim()
      .slice(0, 28) || `Sheet${idx + 1}`;
    let candidate = base;
    let counter = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${base.slice(0, 25)}_${counter++}`;
    }
    usedNames.add(candidate.toLowerCase());
    return { ...sheet, safeName: candidate };
  });

  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    ...safeSheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`),
    '</Types>'
  ].join('');

  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>'
  ].join('');

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets>',
    ...safeSheets.map((s, i) => `<sheet name="${escapeXml(s.safeName)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`),
    '</sheets>',
    '</workbook>'
  ].join('');

  const wbRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    ...safeSheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`),
    `<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    '</Relationships>'
  ].join('');

  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<fonts count="2">',
    '<font><sz val="10"/><name val="Calibri"/></font>',
    '<font><b/><sz val="10"/><name val="Calibri"/></font>',
    '</fonts>',
    '<fills count="3">',
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEFF4FA"/></patternFill></fill>',
    '</fills>',
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>',
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellXfs count="3">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>',
    '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '</cellXfs>',
    '</styleSheet>'
  ].join('');

  const zipEntries = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
    { name: 'xl/styles.xml', data: stylesXml }
  ];

  for (let i = 0; i < safeSheets.length; i++) {
    const sheet = safeSheets[i];
    zipEntries.push({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: buildWorksheetXml(sheet.columns || [], sheet.rows || [])
    });
  }

  return createZipBytes(zipEntries, { compress: true });
}

export function statementsToSummaryRows(statements) {
  return statements.map((s) => ({
    sourceFile: s.sourceFile || '',
    statementId: s.statementId,
    schemaVersion: s.schemaVersion || s.format,
    accountIban: s.accountIban,
    accountIbanValid: s.accountIbanValid === null ? 'N/A' : (s.accountIbanValid ? 'VALID' : 'INVALID'),
    currency: s.currency,
    openingDate: s.openingDate,
    openingBalance: s.openingBalance,
    totalCredits: s.totalCredits,
    totalDebits: s.totalDebits,
    closingDate: s.closingDate,
    closingBalance: s.closingBalance,
    computedClosingBalance: s.computedClosingBalance,
    balanceDifference: s.balanceDifference,
    reconciled: s.reconciled ? 'PASS' : 'MISMATCH',
    transactionCount: String(s.transactionCount),
    skippedPendingCount: String(s.skippedPendingCount || 0),
    warningsText: (s.warnings || []).join(' | ')
  }));
}

export function statementsToTransactionRows(statements) {
  const rows = [];
  for (const s of statements) {
    for (const tx of s.transactions) {
      rows.push(tx);
    }
  }
  return rows;
}

export function invoicesToRegisterRows(invoices) {
  return (invoices || []).map((inv) => {
    const allIssues = [
      ...(inv.validation?.errors || []).map((e) => `ERR ${e.code}: ${e.message}`),
      ...(inv.validation?.warnings || []).map((w) => `WARN ${w.code}: ${w.message}`)
    ];
    return {
      sourceFile: inv.sourceFile || '',
      invoiceNumber: inv.invoiceNumber || '',
      documentType: inv.documentType || 'INVOICE',
      syntax: inv.syntax || '',
      issueDate: inv.issueDate || '',
      dueDate: inv.dueDate || '',
      sellerName: inv.seller?.name || '',
      sellerVatId: inv.seller?.vatId || '',
      sellerCountry: inv.seller?.countryCode || '',
      buyerName: inv.buyer?.name || '',
      buyerVatId: inv.buyer?.vatId || '',
      buyerReference: inv.buyerReference || '',
      taxExclusiveAmount: inv.totals?.taxExclusiveAmount || '0.00',
      taxAmount: inv.totals?.taxAmount || '0.00',
      taxInclusiveAmount: inv.totals?.taxInclusiveAmount || '0.00',
      payableAmount: inv.totals?.payableAmount || '0.00',
      currency: inv.currency || 'EUR',
      primaryVatRate: inv.taxSubtotals?.[0]?.rate || inv.lines?.[0]?.vatRate || '0',
      payeeIban: inv.payment?.iban || '',
      en16931Status: inv.validation?.valid ? 'PASS' : 'FAIL',
      issuesText: allIssues.join(' | ')
    };
  });
}

export function invoicesToLineRows(invoices) {
  const rows = [];
  for (const inv of invoices || []) {
    for (const line of inv.lines || []) {
      rows.push({
        invoiceNumber: inv.invoiceNumber || '',
        issueDate: inv.issueDate || '',
        sellerName: inv.seller?.name || '',
        lineId: line.id || '',
        itemName: [line.name, line.description].filter(Boolean).join(' - '),
        quantity: line.quantity || '1',
        unitCode: line.unitCode || 'C62',
        unitPrice: line.unitPrice || '0.00',
        vatCategory: line.vatCategory || 'S',
        vatRate: line.vatRate || '0',
        lineNetAmount: line.lineNetAmount || '0.00',
        currency: inv.currency || 'EUR'
      });
    }
  }
  return rows;
}

export async function buildStatementWorkbookBytes(statements, { templateId = 'STANDARD', customColumns = null, invoices = [], generatedAtIso = new Date().toISOString() } = {}) {
  const template = resolveTemplate(templateId, customColumns);
  const txRows = statementsToTransactionRows(statements);
  const summaryRows = statementsToSummaryRows(statements);
  const allReconciled = statements.length === 0 || statements.every((s) => s.reconciled);
  const allInvoicesValid = invoices.length === 0 || invoices.every((inv) => inv.validation?.valid);

  const auditColumns = [
    { key: 'field', header: 'Audit Check / Property', width: 32 },
    { key: 'value', header: 'Value', width: 74 }
  ];
  const auditRows = [
    { field: 'Processing Mode', value: '100% Client-Side In-Browser (Zero Server Uploads)' },
    { field: 'Export Preset', value: `${template.id} (${template.label})` },
    { field: 'Bank Statements Processed', value: String(statements.length) },
    { field: 'Booked Transactions Exported', value: String(txRows.length) },
    { field: 'E-Invoices Processed', value: String(invoices.length) },
    { field: 'Statement Control Balance', value: statements.length === 0 ? 'N/A' : (allReconciled ? 'ALL RECONCILED (Opening + Credits - Debits === Closing)' : 'WARNING: ONE OR MORE STATEMENTS HAVE A BALANCE MISMATCH') },
    { field: 'EN 16931 E-Invoice Math', value: invoices.length === 0 ? 'N/A' : (allInvoicesValid ? 'ALL VALID (Line, VAT & Payable Totals Verified)' : 'WARNING: ONE OR MORE E-INVOICES FAILED EN 16931 VALIDATION') },
    { field: 'Formula Injection Protection', value: 'ACTIVE (=/+/-/@/TAB/CR prefixed text cells neutralized)' },
    { field: 'Generated Timestamp (UTC)', value: generatedAtIso },
    { field: 'Legal Disclaimer', value: LEGAL_DISCLAIMER }
  ];

  const sheets = [];
  if (statements.length > 0 || invoices.length === 0) {
    sheets.push({ name: 'Transactions', columns: template.columns, rows: txRows });
    sheets.push({ name: 'Statement Summary', columns: STATEMENT_SUMMARY_COLUMNS, rows: summaryRows });
  }
  if (invoices.length > 0) {
    sheets.push({ name: 'Invoice Register', columns: INVOICE_REGISTER_COLUMNS, rows: invoicesToRegisterRows(invoices) });
    sheets.push({ name: 'Invoice Lines', columns: INVOICE_LINE_COLUMNS, rows: invoicesToLineRows(invoices) });
  }
  sheets.push({ name: 'Control & Notice', columns: auditColumns, rows: auditRows });

  return buildXlsxBytes(sheets);
}

export function buildStatementPdfBytes(statements) {
  return renderStatementsPdfBytes(statements);
}

export function buildBatchPdfBytes(options = {}) {
  return renderBatchPdfBytes(options);
}
