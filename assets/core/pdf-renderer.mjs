/**
 * 100% Isomorphic A4 PDF 1.4 Renderer for Bank/Card Statements & EU Electronic Invoices (Browser, Worker, Node 22+).
 * Uses pure Uint8Array byte assembly (zero Node Buffer or external font dependencies).
 * Also provides createHybridZugferdPdfBytes() for testing embedded XML extraction.
 */

import { concatBytes } from './zip-safe.mjs';

const LEGAL_DISCLAIMER =
  'Technical data format conversion and mathematical control-balance / EN 16931 check only. Does not replace statutory accounting, tax, or legal audit.';

const asciiEncoder = new TextEncoder();

function latin1ToBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

export function toPdfWinAnsiSafe(text) {
  const map = {
    '\u0105': 'a', '\u010d': 'c', '\u0119': 'e', '\u0117': 'e', '\u012f': 'i', '\u0161': 's', '\u0173': 'u', '\u016b': 'u', '\u017e': 'z',
    '\u0104': 'A', '\u010c': 'C', '\u0118': 'E', '\u0116': 'E', '\u012e': 'I', '\u0160': 'S', '\u0172': 'U', '\u016a': 'U', '\u017d': 'Z',
    '\u0101': 'a', '\u0113': 'e', '\u0123': 'g', '\u012b': 'i', '\u0137': 'k', '\u013c': 'l', '\u0146': 'n',
    '\u0100': 'A', '\u0112': 'E', '\u0122': 'G', '\u012a': 'I', '\u0136': 'K', '\u013b': 'L', '\u0145': 'N',
    '\u0142': 'l', '\u0141': 'L', '\u0144': 'n', '\u0143': 'N', '\u015b': 's', '\u015a': 'S', '\u017a': 'z', '\u0179': 'Z', '\u017c': 'z', '\u017b': 'Z'
  };
  let out = '';
  const str = String(text ?? '');
  for (const ch of str) {
    const mapped = map[ch] ?? ch;
    const code = mapped.charCodeAt(0);
    if (code === 0x20ac) {
      out += 'EUR ';
    } else if (mapped === '\\' || mapped === '(' || mapped === ')') {
      out += `\\${mapped}`;
    } else if (code >= 32 && code <= 126) {
      out += mapped;
    } else if (code >= 160 && code <= 255) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += ' ';
    }
  }
  return out;
}

function paginateLinesToPageStreams(lines) {
  const pages = [];
  let currentOps = [
    '0.94 0.96 0.99 rg 36 772 523 42 re f 0 0 0 rg'
  ];
  let y = 795;
  for (const line of lines) {
    const step = line.size + 5;
    if (y - step < 62) {
      currentOps.push(`BT /F1 7.5 Tf 42 34 Td (${toPdfWinAnsiSafe(LEGAL_DISCLAIMER)}) Tj ET`);
      pages.push(currentOps.join('\n'));
      currentOps = [];
      y = 795;
    }
    const font = line.bold ? '/F2' : '/F1';
    currentOps.push(`BT ${font} ${line.size} Tf 42 ${y.toFixed(1)} Td (${toPdfWinAnsiSafe(line.text)}) Tj ET`);
    y -= step;
  }
  currentOps.push(`BT /F1 7.5 Tf 42 34 Td (${toPdfWinAnsiSafe(LEGAL_DISCLAIMER)}) Tj ET`);
  pages.push(currentOps.join('\n'));
  return pages;
}

function buildPdfDocumentBytes(pagesStreamTexts, extraObjects = []) {
  const objects = [];
  const pageIds = [];
  let nextId = 5;

  const pageEntries = pagesStreamTexts.map((streamText) => {
    const pageId = nextId++;
    const contentId = nextId++;
    pageIds.push(pageId);
    return { pageId, contentId, streamBytes: latin1ToBytes(streamText) };
  });

  const extraBuilt = extraObjects.map((ext) => ({
    id: nextId++,
    dictHeader: ext.dictHeader || '',
    streamBytes: ext.streamBytes || null,
    body: ext.body || ''
  }));

  objects.push({ id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' });
  objects.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`
  });
  objects.push({ id: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>' });
  objects.push({ id: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>' });

  for (const p of pageEntries) {
    objects.push({
      id: p.pageId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${p.contentId} 0 R >>`
    });
    objects.push({
      id: p.contentId,
      dictHeader: '',
      streamBytes: p.streamBytes
    });
  }

  for (const ext of extraBuilt) {
    objects.push(ext);
  }

  const headerBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]);
  const chunks = [headerBytes];
  const offsets = [0];
  let bytePos = headerBytes.byteLength;

  for (const obj of objects) {
    offsets[obj.id] = bytePos;
    if (obj.streamBytes) {
      const extraDict = obj.dictHeader ? ` ${obj.dictHeader}` : '';
      const head = asciiEncoder.encode(`${obj.id} 0 obj\n<< /Length ${obj.streamBytes.byteLength}${extraDict} >>\nstream\n`);
      const tail = asciiEncoder.encode('\nendstream\nendobj\n');
      chunks.push(head, obj.streamBytes, tail);
      bytePos += head.byteLength + obj.streamBytes.byteLength + tail.byteLength;
    } else {
      const buf = asciiEncoder.encode(`${obj.id} 0 obj\n${obj.body}\nendobj\n`);
      chunks.push(buf);
      bytePos += buf.byteLength;
    }
  }

  const xrefOffset = bytePos;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  xrefLines.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  chunks.push(asciiEncoder.encode(xrefLines.join('')));

  return concatBytes(chunks);
}

function buildStatementPageStreams(statements) {
  const list = Array.isArray(statements) ? statements : [statements];
  const pages = [];

  for (const stmt of list) {
    const lines = [];
    const pushSection = (heading) => {
      lines.push({ text: '', size: 7, bold: false });
      lines.push({ text: heading, size: 10.5, bold: true });
    };

    lines.push({
      text: `STATEMENT RECONCILIATION REPORT - ${stmt.statementId || 'N/A'}`,
      size: 14,
      bold: true
    });
    lines.push({
      text: `Format: ${stmt.schemaVersion || stmt.format || 'STATEMENT'} | Account: ${stmt.accountIban || '-'} | Currency: ${stmt.currency || 'EUR'}`,
      size: 9,
      bold: false
    });
    lines.push({
      text: `Reconciliation Check: ${stmt.reconciled ? 'PASS (Opening + Credits - Debits === Closing)' : `WARNING (Balance Difference: ${stmt.balanceDifference || '0.00'} ${stmt.currency || 'EUR'})`}`,
      size: 9.5,
      bold: true
    });

    pushSection('LEDGER CONTROL BALANCES');
    lines.push({
      text: `Period: ${stmt.openingDate || '-'} -> ${stmt.closingDate || '-'} | Booked Entries: ${stmt.transactionCount ?? (stmt.transactions?.length || 0)}${stmt.duplicateFitIdCount ? ` | Deduplicated FITIDs: ${stmt.duplicateFitIdCount}` : ''}`,
      size: 9,
      bold: false
    });
    lines.push({
      text: `Opening: ${stmt.openingBalance || '0.00'} | Credits (+): ${stmt.totalCredits || '0.00'} | Debits (-): ${stmt.totalDebits || '0.00'} | Closing: ${stmt.closingBalance || '0.00'} ${stmt.currency || 'EUR'}`,
      size: 9.5,
      bold: true
    });

    if (Array.isArray(stmt.warnings) && stmt.warnings.length > 0) {
      pushSection('NOTES & RECONCILIATION WARNINGS');
      for (const w of stmt.warnings) {
        lines.push({ text: `- ${String(w).slice(0, 96)}`, size: 8, bold: false });
      }
    }

    pushSection('BOOKED TRANSACTIONS');
    for (const tx of stmt.transactions || []) {
      const party = String(tx.counterpartyName || '-').slice(0, 26);
      const ref = String(tx.endToEndId || tx.bankReference || '-').slice(0, 18);
      const rem = String(tx.remittanceInfo || '').slice(0, 34);
      lines.push({
        text: `${tx.bookingDate || '-'} | ${tx.direction || '-'} | ${tx.signedAmount || '0.00'} ${tx.currency || stmt.currency || 'EUR'} | ${party} | Ref: ${ref}${rem ? ` | ${rem}` : ''}`,
        size: 8,
        bold: false
      });
    }

    pages.push(...paginateLinesToPageStreams(lines));
  }

  return pages;
}

function buildInvoicePageStreams(invoices) {
  const list = Array.isArray(invoices) ? invoices : [invoices];
  const pages = [];

  for (const invoice of list) {
    const lines = [];
    const pushSection = (heading) => {
      lines.push({ text: '', size: 7, bold: false });
      lines.push({ text: heading, size: 10.5, bold: true });
    };

    lines.push({
      text: `${invoice.documentType || 'E-INVOICE'} - ${invoice.invoiceNumber || 'N/A'}`,
      size: 15,
      bold: true
    });
    lines.push({
      text: `Standard: ${invoice.syntax || 'EN 16931'} | Issue Date: ${invoice.issueDate || '-'} | Due Date: ${invoice.dueDate || '-'} | Currency: ${invoice.currency || 'EUR'}`,
      size: 9,
      bold: false
    });
    lines.push({
      text: `EN 16931 Check: ${invoice.validation?.valid ? 'PASS (Line, VAT & Payable Totals Verified)' : `FAIL (${invoice.validation?.errorCount || 1} error(s))`}`,
      size: 9.5,
      bold: true
    });

    pushSection('SELLER / SUPPLIER');
    lines.push({ text: `${invoice.seller?.name || '-'} (VAT: ${invoice.seller?.vatId || '-'})`, size: 9.5, bold: false });
    lines.push({
      text: `${invoice.seller?.street || ''} ${invoice.seller?.postalCode || ''} ${invoice.seller?.city || ''} ${invoice.seller?.countryCode || ''}`.trim() || '-',
      size: 9,
      bold: false
    });

    pushSection('BUYER / CUSTOMER');
    lines.push({ text: `${invoice.buyer?.name || '-'} (VAT: ${invoice.buyer?.vatId || '-'})`, size: 9.5, bold: false });
    lines.push({
      text: `${invoice.buyer?.street || ''} ${invoice.buyer?.postalCode || ''} ${invoice.buyer?.city || ''} ${invoice.buyer?.countryCode || ''}`.trim() || '-',
      size: 9,
      bold: false
    });
    if (invoice.buyerReference) {
      lines.push({ text: `Buyer Reference / Leitweg-ID: ${invoice.buyerReference}`, size: 9, bold: false });
    }

    pushSection('INVOICE LINE ITEMS');
    for (const item of invoice.lines || []) {
      const desc = String(item.name || item.description || '-').slice(0, 54);
      lines.push({
        text: `#${item.id || '-'} | ${desc} | ${item.quantity} ${item.unitCode || ''} x ${item.unitPrice} | VAT ${item.vatRate}% | Net: ${item.lineNetAmount} ${invoice.currency}`,
        size: 8.5,
        bold: false
      });
    }

    pushSection('VAT BREAKDOWN & TOTALS');
    for (const sub of invoice.taxSubtotals || []) {
      lines.push({
        text: `VAT ${sub.categoryCode} ${sub.rate}%: Basis ${sub.taxableAmount} ${invoice.currency} -> Tax ${sub.taxAmount} ${invoice.currency}`,
        size: 8.5,
        bold: false
      });
    }
    lines.push({ text: `Tax Exclusive (Net):   ${invoice.totals?.taxExclusiveAmount || '0.00'} ${invoice.currency}`, size: 9.5, bold: false });
    lines.push({ text: `Total VAT:             ${invoice.totals?.taxAmount || '0.00'} ${invoice.currency}`, size: 9.5, bold: false });
    lines.push({ text: `Tax Inclusive (Gross): ${invoice.totals?.taxInclusiveAmount || '0.00'} ${invoice.currency}`, size: 10, bold: true });
    lines.push({ text: `Payable Amount:        ${invoice.totals?.payableAmount || '0.00'} ${invoice.currency}`, size: 11, bold: true });

    if (invoice.payment?.iban) {
      lines.push({
        text: `Payee IBAN: ${invoice.payment.iban}${invoice.payment.bic ? ` (BIC: ${invoice.payment.bic})` : ''}${invoice.payment.paymentId ? ` | Ref: ${invoice.payment.paymentId}` : ''}`,
        size: 9,
        bold: false
      });
    }

    if (invoice.validation?.errors?.length) {
      pushSection('VALIDATION ERRORS');
      for (const err of invoice.validation.errors) {
        lines.push({ text: `- [${err.code}] ${err.message}`, size: 8, bold: false });
      }
    }

    pages.push(...paginateLinesToPageStreams(lines));
  }

  return pages;
}

export function renderStatementsPdfBytes(statements) {
  const list = Array.isArray(statements) ? statements : [statements];
  if (list.length === 0) {
    throw new Error('At least one bank statement is required to render PDF');
  }
  return buildPdfDocumentBytes(buildStatementPageStreams(list));
}

export function renderInvoicesPdfBytes(invoices) {
  const list = Array.isArray(invoices) ? invoices : [invoices];
  if (list.length === 0) {
    throw new Error('At least one electronic invoice is required to render PDF');
  }
  return buildPdfDocumentBytes(buildInvoicePageStreams(list));
}

export function renderBatchPdfBytes({ statements = [], invoices = [] } = {}) {
  const pages = [
    ...(statements.length > 0 ? buildStatementPageStreams(statements) : []),
    ...(invoices.length > 0 ? buildInvoicePageStreams(invoices) : [])
  ];
  if (pages.length === 0) {
    throw new Error('At least one statement or electronic invoice is required to render PDF');
  }
  return buildPdfDocumentBytes(pages);
}

/**
 * Builds a valid PDF 1.4 container with an embedded Flate-compressed (or raw) Factur-X / ZUGFeRD XML stream.
 */
export async function createHybridZugferdPdfBytes(xmlText, { compress = true } = {}) {
  const rawXmlBytes = asciiEncoder.encode(String(xmlText ?? ''));
  let streamBytes = rawXmlBytes;
  let dictHeader = '/Type /EmbeddedFile /Subtype /text#2Fxml';

  if (compress && typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('deflate');
    const writer = cs.writable.getWriter();
    const reader = cs.readable.getReader();
    writer.write(rawXmlBytes);
    writer.close();
    const chunks = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    streamBytes = concatBytes(chunks);
    dictHeader = '/Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode';
  }

  const coverOps = [
    'BT /F2 14 Tf 42 780 Td (Hybrid ZUGFeRD / Factur-X PDF/A-3 Invoice Container) Tj ET',
    'BT /F1 10 Tf 42 758 Td (Embedded machine-readable EN 16931 XML invoice stream attached.) Tj ET'
  ].join('\n');

  return buildPdfDocumentBytes([coverOps], [{ dictHeader, streamBytes }]);
}
