/**
 * Dedicated Web Worker engine for 100% local EU Bank Statement & E-Invoice parsing & export.
 * Handles ISO 20022 CAMT.053, SWIFT MT940, OFX 1.x SGML / OFX 2.x XML, QFX, QIF, and EN 16931
 * E-Invoices (UBL 2.1, Peppol, XRechnung, CII D16B, KSeF, and ZUGFeRD/Factur-X PDF/A-3).
 * Enforces Free vs PRO limits, single-file & cumulative byte caps, XML limits,
 * FITID deduplication, and ZIP bomb guardrails off the main UI thread.
 */

import {
  detectFinancialDocumentKind,
  parseBankStatement,
  deduplicateStatementsByFitId,
  parseElectronicInvoice,
  invoicesToDatevRows,
  statementTransactionsToDatevRows,
  buildDatevBuchungsstapelCsv,
  extractSafeZipEntries,
  resolveTemplate,
  INVOICE_REGISTER_COLUMNS,
  toSafeCsv,
  statementsToSummaryRows,
  statementsToTransactionRows,
  invoicesToRegisterRows,
  invoicesToLineRows,
  buildStatementWorkbookBytes,
  buildBatchPdfBytes,
  LEGAL_DISCLAIMER
} from '../core/index.mjs';

export const WORKER_SECURITY_LIMITS = Object.freeze({
  freeMaxFiles: 1,
  proMaxFiles: 250,
  maxSingleFileBytes: 15 * 1024 * 1024,
  maxZipBytes: 25 * 1024 * 1024,
  maxZipEntries: 250,
  maxTotalUncompressedBytes: 60 * 1024 * 1024,
  maxCompressionRatio: 40,
  maxXmlDepth: 48,
  maxXmlNodes: 200_000
});

const SUPPORTED_EXT_RE = /\.(xml|sta|mt940|940|ofx|qfx|qif|txt|pdf)$/i;

function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new TextEncoder().encode(String(data ?? ''));
}

export async function processStatementBatchRequest(payload = {}) {
  const {
    files = [],
    isPro = false,
    templateId = 'STANDARD',
    customColumns = null,
    deduplicateFitId = true,
    limits: customLimits = {}
  } = payload;

  const limits = { ...WORKER_SECURITY_LIMITS, ...customLimits };
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('No statement or e-invoice files provided');
  }

  const template = resolveTemplate(templateId, customColumns);
  if (template.proOnly && !isPro) {
    const err = new Error(`Template "${template.id}" requires a PRO license key.`);
    err.code = 'PRO_REQUIRED_TEMPLATE';
    throw err;
  }

  if (!isPro && files.length > limits.freeMaxFiles) {
    const err = new Error(`Batch conversion of ${files.length} files requires PRO (Free tier processes 1 file at a time).`);
    err.code = 'PRO_REQUIRED_BATCH';
    throw err;
  }
  if (files.length > limits.proMaxFiles) {
    throw new Error(`Batch exceeds maximum allowed file count (${files.length} > ${limits.proMaxFiles})`);
  }

  const expandedInputs = [];
  let cumulativeBytes = 0;

  for (const inputFile of files) {
    const name = String(inputFile?.name || 'document.xml').trim();
    const bytes = toUint8Array(inputFile?.bytes ?? inputFile?.content ?? '');
    const isZip =
      /\.zip$/i.test(name) ||
      (bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04);

    if (isZip) {
      if (!isPro) {
        const err = new Error('ZIP batch archive extraction requires a PRO license key.');
        err.code = 'PRO_REQUIRED_ZIP';
        throw err;
      }
      const zipEntries = await extractSafeZipEntries(bytes, {
        maxZipBytes: limits.maxZipBytes,
        maxEntries: limits.maxZipEntries,
        maxSingleEntryBytes: limits.maxSingleFileBytes,
        maxTotalUncompressedBytes: limits.maxTotalUncompressedBytes - cumulativeBytes,
        maxCompressionRatio: limits.maxCompressionRatio
      });

      const candidateEntries = zipEntries.filter((e) => SUPPORTED_EXT_RE.test(e.name));
      if (candidateEntries.length === 0) {
        throw new Error(`ZIP archive "${name}" contains no supported .xml, .pdf, .sta, .mt940, .ofx, .qfx, or .qif files`);
      }
      for (const entry of candidateEntries) {
        cumulativeBytes += entry.sizeBytes;
        if (cumulativeBytes > limits.maxTotalUncompressedBytes) {
          throw new Error(`Cumulative document size exceeds ${limits.maxTotalUncompressedBytes} bytes`);
        }
        expandedInputs.push({ name: `${name}:${entry.name}`, bytes: entry.bytes });
      }
    } else {
      if (bytes.byteLength === 0) {
        throw new Error(`File "${name}" is empty`);
      }
      if (bytes.byteLength > limits.maxSingleFileBytes) {
        throw new Error(`File "${name}" exceeds maximum size (${bytes.byteLength} > ${limits.maxSingleFileBytes} bytes)`);
      }
      cumulativeBytes += bytes.byteLength;
      if (cumulativeBytes > limits.maxTotalUncompressedBytes) {
        throw new Error(`Cumulative document size exceeds ${limits.maxTotalUncompressedBytes} bytes`);
      }
      expandedInputs.push({ name, bytes });
    }
  }

  if (expandedInputs.length > limits.proMaxFiles) {
    throw new Error(`Total extracted files (${expandedInputs.length}) exceed limit (${limits.proMaxFiles})`);
  }

  const rawStatements = [];
  const allInvoices = [];
  const xmlLimits = {
    maxBytes: limits.maxSingleFileBytes,
    maxDepth: limits.maxXmlDepth,
    maxNodes: limits.maxXmlNodes
  };

  for (const item of expandedInputs) {
    const kind = detectFinancialDocumentKind(item.bytes, item.name);
    if (kind === 'BANK_STATEMENT') {
      const parsed = parseBankStatement(item.bytes, { fileName: item.name, deduplicateFitId, xmlLimits });
      for (const stmt of parsed.statements) {
        rawStatements.push(stmt);
      }
    } else {
      const inv = await parseElectronicInvoice(item.bytes, { fileName: item.name, xmlLimits });
      allInvoices.push(inv);
    }
  }

  const allStatements = deduplicateFitId && rawStatements.length > 1
    ? deduplicateStatementsByFitId(rawStatements)
    : rawStatements;

  const summaryRows = statementsToSummaryRows(allStatements);
  const transactionRows = statementsToTransactionRows(allStatements);
  const invoiceRegisterRows = invoicesToRegisterRows(allInvoices);
  const invoiceLineRows = invoicesToLineRows(allInvoices);

  let csvText;
  if (template.id === 'DATEV_EXTF') {
    const datevRows = [
      ...statementTransactionsToDatevRows(allStatements),
      ...invoicesToDatevRows(allInvoices)
    ];
    const primaryCcy = allStatements[0]?.currency || allInvoices[0]?.currency || 'EUR';
    csvText = buildDatevBuchungsstapelCsv(datevRows, { currency: primaryCcy });
  } else if (allStatements.length === 0 && allInvoices.length > 0) {
    csvText = toSafeCsv(INVOICE_REGISTER_COLUMNS, invoiceRegisterRows, {
      delimiter: template.delimiter,
      decimalSeparator: template.decimalSeparator,
      includeDisclaimerComment: false
    });
  } else {
    csvText = toSafeCsv(template.columns, transactionRows, {
      delimiter: template.delimiter,
      decimalSeparator: template.decimalSeparator,
      includeDisclaimerComment: false
    });
  }

  const xlsxBytes = await buildStatementWorkbookBytes(allStatements, {
    templateId: template.id,
    customColumns,
    invoices: allInvoices
  });

  const pdfBytes = allStatements.length > 0 || allInvoices.length > 0
    ? buildBatchPdfBytes({ statements: allStatements, invoices: allInvoices })
    : null;

  const sanitizedPreviewStatements = allStatements.map((s) => ({
    sourceFile: s.sourceFile,
    statementId: s.statementId,
    format: s.format,
    schemaVersion: s.schemaVersion,
    accountIban: s.accountIban,
    accountIbanValid: s.accountIbanValid,
    currency: s.currency,
    openingDate: s.openingDate,
    closingDate: s.closingDate,
    openingBalance: s.openingBalance,
    totalCredits: s.totalCredits,
    totalDebits: s.totalDebits,
    computedClosingBalance: s.computedClosingBalance,
    closingBalance: s.closingBalance,
    balanceDifference: s.balanceDifference,
    reconciled: s.reconciled,
    skippedPendingCount: s.skippedPendingCount,
    duplicateFitIdCount: s.duplicateFitIdCount || 0,
    warnings: s.warnings,
    transactionCount: s.transactionCount
  }));

  const mode =
    allStatements.length > 0 && allInvoices.length > 0
      ? 'MIXED'
      : allInvoices.length > 0
        ? 'EINVOICE'
        : 'STATEMENT';

  const allStatementsReconciled = allStatements.every((s) => s.reconciled);
  const allInvoicesValid = allInvoices.every((inv) => inv.validation?.valid);

  return {
    mode,
    fileCount: expandedInputs.length,
    statementCount: allStatements.length,
    transactionCount: transactionRows.length,
    invoiceCount: allInvoices.length,
    invoiceLineCount: invoiceLineRows.length,
    allReconciled: allStatementsReconciled && allInvoicesValid,
    allStatementsReconciled,
    allInvoicesValid,
    templateId: template.id,
    statements: sanitizedPreviewStatements,
    summaryRows,
    previewTransactions: transactionRows.slice(0, 200),
    invoices: allInvoices.slice(0, 200),
    invoiceRegisterRows: invoiceRegisterRows.slice(0, 200),
    previewInvoiceLines: invoiceLineRows.slice(0, 200),
    csvText,
    xlsxBytes,
    pdfBytes,
    disclaimer: LEGAL_DISCLAIMER
  };
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function' && typeof process === 'undefined') {
  self.addEventListener('message', async (event) => {
    const { requestId, action, payload } = event.data || {};
    if (action !== 'CONVERT_BATCH') return;
    try {
      const result = await processStatementBatchRequest(payload);
      const transferList = [result.xlsxBytes.buffer];
      if (result.pdfBytes?.buffer) transferList.push(result.pdfBytes.buffer);
      self.postMessage({ requestId, ok: true, result }, transferList);
    } catch (err) {
      self.postMessage({
        requestId,
        ok: false,
        error: {
          message: err?.message || 'Unexpected conversion error',
          code: err?.code || 'WORKER_ERROR'
        }
      });
    }
  });
}
