/**
 * Deterministic 100% Isomorphic EU E-Invoice Parser & EN 16931 Validator.
 *
 * Runs identically in Browser, Dedicated Web Worker, and Node 22+ with ZERO Node builtins:
 * - OASIS UBL 2.1 Invoice & CreditNote (Peppol BIS Billing 3.0, XRechnung UBL)
 * - UN/CEFACT CrossIndustryInvoice D16B (XRechnung CII, ZUGFeRD 2.x, Factur-X)
 * - Polish KSeF FA(2) & FA(3) structured XML invoices
 * - Hybrid ZUGFeRD / Factur-X PDF/A-3 files (embedded XML extraction via DecompressionStream)
 */

import {
  getCurrencyDecimals,
  parseMinorUnits,
  parseScaledBigInt,
  roundMicroToCents,
  formatMinorUnits,
  formatCents,
  formatMicroTrimmed,
  multiplyMicro,
  calculatePercentCents,
  validateIbanChecksum,
  validateEuVatFormat
} from './money.mjs';
import {
  parseSafeXml,
  findChild,
  findChildren,
  findPathNode,
  findPathText
} from './xml-safe.mjs';
import { concatBytes } from './zip-safe.mjs';
import { isOfxText, isQifText } from './ofx-qif-parser.mjs';

const MAX_PDF_INFLATE_BYTES = 10 * 1024 * 1024;
const XML_INVOICE_ROOT_RE = /<(?:[A-Za-z0-9_]+:)?(?:Invoice|CreditNote|CrossIndustryInvoice|Faktura)[\s>]/;
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const latin1Decoder = new TextDecoder('iso-8859-1');

function toUint8(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return new TextEncoder().encode(String(input ?? ''));
}

function indexOfSubarray(haystack, needle, fromIndex = 0) {
  const max = haystack.length - needle.length;
  outer: for (let i = Math.max(0, fromIndex); i <= max; i++) {
    if (haystack[i] !== needle[0]) continue;
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

async function inflateStreamWithLimit(compressedBytes, format, maxBytes) {
  if (typeof DecompressionStream === 'undefined') return null;
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  writer.write(compressedBytes).catch(() => {});
  writer.close().catch(() => {});

  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    }
    return concatBytes(chunks);
  } catch {
    return null;
  }
}

export async function extractEmbeddedXmlFromPdf(pdfInput, { maxInflateBytes = MAX_PDF_INFLATE_BYTES } = {}) {
  const bytes = toUint8(pdfInput);
  if (bytes.byteLength < 8 || latin1Decoder.decode(bytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error('Input is not a valid PDF document (%PDF- header missing)');
  }

  const rawLatin1 = latin1Decoder.decode(bytes);
  if (XML_INVOICE_ROOT_RE.test(rawLatin1)) {
    const xmlStart = rawLatin1.search(/<\?xml|<([A-Za-z0-9_]+:)?(Invoice|CreditNote|CrossIndustryInvoice|Faktura)\b/);
    if (xmlStart !== -1) {
      const tail = rawLatin1.slice(xmlStart);
      const endMatch = /<\/(?:[A-Za-z0-9_]+:)?(?:Invoice|CreditNote|CrossIndustryInvoice|Faktura)>/.exec(tail);
      if (endMatch) {
        const xmlBytes = bytes.subarray(xmlStart, xmlStart + endMatch.index + endMatch[0].length);
        return utf8Decoder.decode(xmlBytes).trim();
      }
    }
  }

  const streamToken = new Uint8Array([0x73, 0x74, 0x72, 0x65, 0x61, 0x6d]); // 'stream'
  const endStreamToken = new Uint8Array([0x65, 0x6e, 0x64, 0x73, 0x74, 0x72, 0x65, 0x61, 0x6d]); // 'endstream'
  let searchPos = 0;

  while (searchPos < bytes.length) {
    const streamIdx = indexOfSubarray(bytes, streamToken, searchPos);
    if (streamIdx === -1) break;
    const dictStart = Math.max(0, streamIdx - 512);
    const dictHeader = latin1Decoder.decode(bytes.subarray(dictStart, streamIdx));

    let dataStart = streamIdx + streamToken.length;
    if (bytes[dataStart] === 0x0d && bytes[dataStart + 1] === 0x0a) {
      dataStart += 2;
    } else if (bytes[dataStart] === 0x0a || bytes[dataStart] === 0x0d) {
      dataStart += 1;
    } else {
      searchPos = streamIdx + 6;
      continue;
    }

    const endIdx = indexOfSubarray(bytes, endStreamToken, dataStart);
    if (endIdx === -1) break;

    let dataEnd = endIdx;
    if (bytes[dataEnd - 2] === 0x0d && bytes[dataEnd - 1] === 0x0a) {
      dataEnd -= 2;
    } else if (bytes[dataEnd - 1] === 0x0a || bytes[dataEnd - 1] === 0x0d) {
      dataEnd -= 1;
    }

    const chunk = bytes.subarray(dataStart, dataEnd);
    if (/\/FlateDecode\b/.test(dictHeader) && chunk.byteLength > 0 && chunk.byteLength <= maxInflateBytes) {
      let inflated = await inflateStreamWithLimit(chunk, 'deflate', maxInflateBytes);
      if (!inflated) {
        inflated = await inflateStreamWithLimit(chunk, 'deflate-raw', maxInflateBytes);
      }
      if (inflated) {
        const candidate = utf8Decoder.decode(inflated);
        if (XML_INVOICE_ROOT_RE.test(candidate)) {
          return candidate.trim();
        }
      }
    }
    searchPos = endIdx + endStreamToken.length;
  }

  throw new Error('No embedded ZUGFeRD / Factur-X / UBL XML e-invoice stream found inside PDF');
}

export function isPdfBytes(input) {
  const bytes = toUint8(input);
  return bytes.byteLength >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d;
}

export function detectFinancialDocumentKind(rawInput, fileName = '') {
  if (/\.pdf$/i.test(fileName) || isPdfBytes(rawInput)) {
    return 'EINVOICE_PDF';
  }
  const text = rawInput instanceof Uint8Array || rawInput instanceof ArrayBuffer
    ? utf8Decoder.decode(toUint8(rawInput).subarray(0, 4096))
    : String(rawInput ?? '').slice(0, 4096);
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1).trim() : text.trim();
  if (!cleaned) {
    throw new Error('Input file is empty');
  }
  if (isOfxText(cleaned) || isQifText(cleaned) || /\.(ofx|qfx|qif)$/i.test(fileName)) {
    return 'BANK_STATEMENT';
  }
  if (/(?:^|\n):20:/.test(cleaned) && /(?:^|\n):60[FM]:/.test(cleaned)) {
    return 'BANK_STATEMENT';
  }
  if (cleaned.startsWith('<')) {
    if (/<(?:[A-Za-z0-9_]+:)?BkToCstmrStmt\b|camt\.053/i.test(cleaned)) {
      return 'BANK_STATEMENT';
    }
    if (XML_INVOICE_ROOT_RE.test(cleaned)) {
      return 'EINVOICE_XML';
    }
  }
  throw new Error('Unsupported document format (expected CAMT.053 XML, SWIFT MT940, OFX/QFX, QIF, or EN 16931 UBL/CII/Peppol/XRechnung/KSeF/ZUGFeRD e-invoice)');
}

function normalizeDateString(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (/^\d{8}$/.test(str)) {
    return `${str.slice(0, 4)}-${str.slice(4, 6)}-${str.slice(6, 8)}`;
  }
  return str.slice(0, 10);
}

function isValidIsoDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parts = dateStr.split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function safeParseMinor(raw, decimals, fieldLabel, errors) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  try {
    return parseMinorUnits(raw, decimals, { allowRoundHalfUp: true });
  } catch {
    errors.push({
      code: 'BR-FORMAT-AMOUNT',
      message: `Invalid monetary amount in ${fieldLabel}: "${String(raw).slice(0, 40)}"`
    });
    return null;
  }
}

function safeParseMicro(raw, fieldLabel, errors, fallback = 0n) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return fallback;
  try {
    return parseScaledBigInt(raw, 6);
  } catch {
    errors.push({
      code: 'BR-FORMAT-DECIMAL',
      message: `Invalid decimal value in ${fieldLabel}: "${String(raw).slice(0, 40)}"`
    });
    return fallback;
  }
}

function parseUblParty(partyNode) {
  if (!partyNode) {
    return { name: '', vatId: '', legalId: '', endpointId: '', street: '', city: '', postalCode: '', countryCode: '' };
  }
  const actualParty = findChild(partyNode, 'Party') || partyNode;
  const regName = findPathText(actualParty, ['PartyLegalEntity', 'RegistrationName']);
  const partyName = findPathText(actualParty, ['PartyName', 'Name']);
  const legalId = findPathText(actualParty, ['PartyLegalEntity', 'CompanyID']);
  const endpointId = findPathText(actualParty, ['EndpointID']);

  let vatId = '';
  for (const taxSchemeNode of findChildren(actualParty, 'PartyTaxScheme')) {
    const cid = findPathText(taxSchemeNode, ['CompanyID']);
    const schemeId = findPathText(taxSchemeNode, ['TaxScheme', 'ID']).toUpperCase();
    if (cid && (schemeId === 'VAT' || !vatId)) {
      vatId = cid.trim();
    }
  }

  const addr = findChild(actualParty, 'PostalAddress');
  return {
    name: (regName || partyName || '').trim(),
    vatId,
    legalId: legalId.trim(),
    endpointId: endpointId.trim(),
    street: findPathText(addr, ['StreetName']).trim(),
    city: findPathText(addr, ['CityName']).trim(),
    postalCode: findPathText(addr, ['PostalZone']).trim(),
    countryCode: findPathText(addr, ['Country', 'IdentificationCode']).trim().toUpperCase()
  };
}

function parseUblDocument(root, sourceContainer, sourceFile) {
  const errors = [];
  const warnings = [];
  const isCreditNote = root.localName === 'CreditNote';
  const customizationId = findPathText(root, ['CustomizationID']).trim();
  const profileId = findPathText(root, ['ProfileID']).trim();
  const invoiceNumber = findPathText(root, ['ID']).trim();
  const issueDate = normalizeDateString(findPathText(root, ['IssueDate']));
  const dueDate =
    normalizeDateString(findPathText(root, ['DueDate'])) ||
    normalizeDateString(findPathText(root, ['PaymentMeans', 'PaymentDueDate']));
  const typeCode =
    findPathText(root, ['InvoiceTypeCode']).trim() ||
    findPathText(root, ['CreditNoteTypeCode']).trim() ||
    (isCreditNote ? '381' : '380');
  const currency = findPathText(root, ['DocumentCurrencyCode']).trim().toUpperCase() || 'EUR';
  const decimals = getCurrencyDecimals(currency);
  const buyerReference =
    findPathText(root, ['BuyerReference']).trim() ||
    findPathText(root, ['OrderReference', 'ID']).trim();

  const seller = parseUblParty(findChild(root, 'AccountingSupplierParty'));
  const buyer = parseUblParty(findChild(root, 'AccountingCustomerParty'));

  const paymentMeans = findChild(root, 'PaymentMeans');
  const payment = {
    meansCode: findPathText(paymentMeans, ['PaymentMeansCode']).trim(),
    paymentId: findPathText(paymentMeans, ['PaymentID']).trim(),
    iban: findPathText(paymentMeans, ['PayeeFinancialAccount', 'ID']).replace(/\s+/g, '').toUpperCase(),
    bic: findPathText(paymentMeans, ['PayeeFinancialAccount', 'FinancialInstitutionBranch', 'ID']).trim().toUpperCase()
  };

  let headerAllowancesCents = 0n;
  let headerChargesCents = 0n;
  for (const ac of findChildren(root, 'AllowanceCharge')) {
    const isCharge = findPathText(ac, ['ChargeIndicator']).trim().toLowerCase() === 'true';
    const amt = safeParseMinor(findPathText(ac, ['Amount']), decimals, 'AllowanceCharge/Amount', errors) ?? 0n;
    if (isCharge) headerChargesCents += amt;
    else headerAllowancesCents += amt;
  }

  const taxTotalCandidates = findChildren(root, 'TaxTotal');
  const taxTotalNode =
    taxTotalCandidates.find((n) => {
      const amtNode = findChild(n, 'TaxAmount');
      const ccy = String(amtNode?.attrs?.currencyID || '').trim().toUpperCase();
      return (!ccy || ccy === currency) && findChildren(n, 'TaxSubtotal').length > 0;
    }) ||
    taxTotalCandidates.find((n) => {
      const amtNode = findChild(n, 'TaxAmount');
      const ccy = String(amtNode?.attrs?.currencyID || '').trim().toUpperCase();
      return !ccy || ccy === currency;
    }) ||
    taxTotalCandidates[0] ||
    null;

  const declaredTaxCents = safeParseMinor(findPathText(taxTotalNode, ['TaxAmount']), decimals, 'TaxTotal/TaxAmount', errors);
  const taxSubtotals = findChildren(taxTotalNode, 'TaxSubtotal').map((sub, idx) => {
    const taxableCents = safeParseMinor(findPathText(sub, ['TaxableAmount']), decimals, `TaxSubtotal[${idx + 1}]/TaxableAmount`, errors) ?? 0n;
    const taxAmtCents = safeParseMinor(findPathText(sub, ['TaxAmount']), decimals, `TaxSubtotal[${idx + 1}]/TaxAmount`, errors) ?? 0n;
    const percentRaw =
      findPathText(sub, ['TaxCategory', 'Percent']) ||
      findPathText(sub, ['Percent']) ||
      '0';
    const rateMicro = safeParseMicro(percentRaw, `TaxSubtotal[${idx + 1}]/Percent`, errors, 0n);
    const categoryCode = findPathText(sub, ['TaxCategory', 'ID']).trim().toUpperCase() || 'S';
    return {
      categoryCode,
      rate: formatMicroTrimmed(rateMicro, 0),
      rateMicro,
      taxableCents,
      taxAmtCents,
      taxableAmount: formatMinorUnits(taxableCents, decimals),
      taxAmount: formatMinorUnits(taxAmtCents, decimals)
    };
  });

  const lineTag = isCreditNote ? 'CreditNoteLine' : 'InvoiceLine';
  const qtyTag = isCreditNote ? 'CreditedQuantity' : 'InvoicedQuantity';
  const lineNodes = findChildren(root, lineTag);

  const lines = lineNodes.map((ln, idx) => {
    const id = findPathText(ln, ['ID']).trim() || String(idx + 1);
    const qtyNode = findChild(ln, qtyTag);
    const qtyMicro = safeParseMicro(qtyNode?.text, `${lineTag}[${id}]/${qtyTag}`, errors, 1_000_000n);
    const unitCode = (qtyNode?.attrs?.unitCode || 'C62').trim();
    const lineNetCents = safeParseMinor(findPathText(ln, ['LineExtensionAmount']), decimals, `${lineTag}[${id}]/LineExtensionAmount`, errors) ?? 0n;

    const itemNode = findChild(ln, 'Item');
    const name = findPathText(itemNode, ['Name']).trim();
    const description = findPathText(itemNode, ['Description']).trim();
    const taxCatNode = findChild(itemNode, 'ClassifiedTaxCategory') || findPathNode(ln, ['TaxTotal', 'TaxSubtotal', 'TaxCategory']);
    const vatCategory = findPathText(taxCatNode, ['ID']).trim().toUpperCase() || 'S';
    const vatRateMicro = safeParseMicro(findPathText(taxCatNode, ['Percent']) || '0', `${lineTag}[${id}]/Percent`, errors, 0n);

    const priceNode = findChild(ln, 'Price');
    const unitPriceMicro = safeParseMicro(findPathText(priceNode, ['PriceAmount']) || '0', `${lineTag}[${id}]/PriceAmount`, errors, 0n);
    const baseQtyMicro = safeParseMicro(findPathText(priceNode, ['BaseQuantity']) || '1', `${lineTag}[${id}]/BaseQuantity`, errors, 1_000_000n);

    return {
      id,
      name: name || description || `Item ${id}`,
      description,
      quantity: formatMicroTrimmed(qtyMicro, 0),
      qtyMicro,
      unitCode,
      unitPrice: formatMicroTrimmed(unitPriceMicro, 2),
      unitPriceMicro,
      baseQtyMicro: baseQtyMicro > 0n ? baseQtyMicro : 1_000_000n,
      vatCategory,
      vatRate: formatMicroTrimmed(vatRateMicro, 0),
      vatRateMicro,
      lineNetCents,
      lineNetAmount: formatMinorUnits(lineNetCents, decimals)
    };
  });

  const lmt = findChild(root, 'LegalMonetaryTotal');
  const lineExtensionCents = safeParseMinor(findPathText(lmt, ['LineExtensionAmount']), decimals, 'LegalMonetaryTotal/LineExtensionAmount', errors);
  const allowanceTotalCents = safeParseMinor(findPathText(lmt, ['AllowanceTotalAmount']), decimals, 'LegalMonetaryTotal/AllowanceTotalAmount', errors) ?? headerAllowancesCents;
  const chargeTotalCents = safeParseMinor(findPathText(lmt, ['ChargeTotalAmount']), decimals, 'LegalMonetaryTotal/ChargeTotalAmount', errors) ?? headerChargesCents;
  const taxExclusiveCents = safeParseMinor(findPathText(lmt, ['TaxExclusiveAmount']), decimals, 'LegalMonetaryTotal/TaxExclusiveAmount', errors);
  const taxInclusiveCents = safeParseMinor(findPathText(lmt, ['TaxInclusiveAmount']), decimals, 'LegalMonetaryTotal/TaxInclusiveAmount', errors);
  const prepaidCents = safeParseMinor(findPathText(lmt, ['PrepaidAmount']), decimals, 'LegalMonetaryTotal/PrepaidAmount', errors) ?? 0n;
  const roundingCents = safeParseMinor(findPathText(lmt, ['PayableRoundingAmount']), decimals, 'LegalMonetaryTotal/PayableRoundingAmount', errors) ?? 0n;
  const payableCents = safeParseMinor(findPathText(lmt, ['PayableAmount']), decimals, 'LegalMonetaryTotal/PayableAmount', errors);

  let profile = 'UBL_2.1';
  if (customizationId.toLowerCase().includes('peppol')) profile = 'PEPPOL_BIS_3.0';
  else if (customizationId.toLowerCase().includes('xrechnung')) profile = 'XRECHNUNG_UBL';

  return finalizeAndValidateInvoice({
    sourceFile,
    syntax: sourceContainer === 'PDF' ? `ZUGFERD_${profile}` : profile,
    sourceContainer,
    documentType: isCreditNote ? 'CREDIT_NOTE' : 'INVOICE',
    typeCode,
    customizationId,
    profileId,
    invoiceNumber,
    issueDate,
    dueDate,
    currency,
    decimals,
    buyerReference,
    seller,
    buyer,
    payment,
    lines,
    taxSubtotals,
    rawTotals: {
      lineExtensionCents,
      allowanceTotalCents,
      chargeTotalCents,
      taxExclusiveCents,
      declaredTaxCents,
      taxInclusiveCents,
      prepaidCents,
      roundingCents,
      payableCents
    },
    errors,
    warnings
  });
}

function parseCiiParty(partyNode) {
  if (!partyNode) {
    return { name: '', vatId: '', legalId: '', endpointId: '', street: '', city: '', postalCode: '', countryCode: '' };
  }
  const name = findPathText(partyNode, ['Name']).trim();
  const legalId = findPathText(partyNode, ['SpecifiedLegalOrganization', 'ID']).trim();
  const endpointId = findPathText(partyNode, ['URIUniversalCommunication', 'URIID']).trim();
  let vatId = '';
  for (const reg of findChildren(partyNode, 'SpecifiedTaxRegistration')) {
    const idNode = findChild(reg, 'ID');
    const scheme = (idNode?.attrs?.schemeID || '').toUpperCase();
    if (idNode?.text && (scheme === 'VA' || !vatId)) {
      vatId = idNode.text.trim();
    }
  }
  const addr = findChild(partyNode, 'PostalTradeAddress');
  return {
    name,
    vatId,
    legalId,
    endpointId,
    street: (findPathText(addr, ['LineOne']) || findPathText(addr, ['StreetName'])).trim(),
    city: findPathText(addr, ['CityName']).trim(),
    postalCode: findPathText(addr, ['PostcodeCode']).trim(),
    countryCode: findPathText(addr, ['CountryID']).trim().toUpperCase()
  };
}

function parseCiiDocument(root, sourceContainer, sourceFile) {
  const errors = [];
  const warnings = [];
  const customizationId = findPathText(root, ['ExchangedDocumentContext', 'GuidelineSpecifiedDocumentContextParameter', 'ID']).trim();
  const profileId = findPathText(root, ['ExchangedDocumentContext', 'BusinessProcessSpecifiedDocumentContextParameter', 'ID']).trim();
  const exDoc = findChild(root, 'ExchangedDocument');
  const invoiceNumber = findPathText(exDoc, ['ID']).trim();
  const typeCode = findPathText(exDoc, ['TypeCode']).trim() || '380';
  const isCreditNote = typeCode === '381' || typeCode === '261';
  const issueDate = normalizeDateString(findPathText(exDoc, ['IssueDateTime', 'DateTimeString']));

  const tx = findChild(root, 'SupplyChainTradeTransaction');
  const agreement = findChild(tx, 'ApplicableHeaderTradeAgreement');
  const settlement = findChild(tx, 'ApplicableHeaderTradeSettlement');

  const buyerReference = findPathText(agreement, ['BuyerReference']).trim();
  const seller = parseCiiParty(findChild(agreement, 'SellerTradeParty'));
  const buyer = parseCiiParty(findChild(agreement, 'BuyerTradeParty'));

  const currency = findPathText(settlement, ['InvoiceCurrencyCode']).trim().toUpperCase() || 'EUR';
  const decimals = getCurrencyDecimals(currency);
  const dueDate = normalizeDateString(
    findPathText(settlement, ['SpecifiedTradePaymentTerms', 'DueDateDateTime', 'DateTimeString'])
  );
  const pmNode = findChild(settlement, 'SpecifiedTradeSettlementPaymentMeans');
  const payment = {
    meansCode: findPathText(pmNode, ['TypeCode']).trim(),
    paymentId: findPathText(settlement, ['PaymentReference']).trim(),
    iban: findPathText(pmNode, ['PayeePartyCreditorFinancialAccount', 'IBANID']).replace(/\s+/g, '').toUpperCase(),
    bic: findPathText(pmNode, ['PayeeSpecifiedCreditorFinancialInstitution', 'BICID']).trim().toUpperCase()
  };

  const taxSubtotals = findChildren(settlement, 'ApplicableTradeTax').map((sub, idx) => {
    const taxableCents = safeParseMinor(findPathText(sub, ['BasisAmount']), decimals, `ApplicableTradeTax[${idx + 1}]/BasisAmount`, errors) ?? 0n;
    const taxAmtCents = safeParseMinor(findPathText(sub, ['CalculatedAmount']), decimals, `ApplicableTradeTax[${idx + 1}]/CalculatedAmount`, errors) ?? 0n;
    const rateRaw = findPathText(sub, ['RateApplicablePercent']) || '0';
    const rateMicro = safeParseMicro(rateRaw, `ApplicableTradeTax[${idx + 1}]/RateApplicablePercent`, errors, 0n);
    const categoryCode = findPathText(sub, ['CategoryCode']).trim().toUpperCase() || 'S';
    return {
      categoryCode,
      rate: formatMicroTrimmed(rateMicro, 0),
      rateMicro,
      taxableCents,
      taxAmtCents,
      taxableAmount: formatMinorUnits(taxableCents, decimals),
      taxAmount: formatMinorUnits(taxAmtCents, decimals)
    };
  });

  const lineNodes = findChildren(tx, 'IncludedSupplyChainTradeLineItem');
  const lines = lineNodes.map((ln, idx) => {
    const id = findPathText(ln, ['AssociatedDocumentLineDocument', 'LineID']).trim() || String(idx + 1);
    const prod = findChild(ln, 'SpecifiedTradeProduct');
    const name = findPathText(prod, ['Name']).trim();
    const description = findPathText(prod, ['Description']).trim();
    const lineAgr = findChild(ln, 'SpecifiedTradeLineAgreement');
    const priceNode = findChild(lineAgr, 'NetPriceProductTradePrice');
    const unitPriceMicro = safeParseMicro(findPathText(priceNode, ['ChargeAmount']) || '0', `Line[${id}]/ChargeAmount`, errors, 0n);
    const baseQtyMicro = safeParseMicro(findPathText(priceNode, ['BasisQuantity']) || '1', `Line[${id}]/BasisQuantity`, errors, 1_000_000n);
    const qtyNode = findPathNode(ln, ['SpecifiedTradeDelivery', 'BilledQuantity']);
    const qtyMicro = safeParseMicro(qtyNode?.text, `Line[${id}]/BilledQuantity`, errors, 1_000_000n);
    const unitCode = (qtyNode?.attrs?.unitCode || 'C62').trim();
    const lineSettl = findChild(ln, 'SpecifiedTradeLineSettlement');
    const lineTax = findChild(lineSettl, 'ApplicableTradeTax');
    const vatCategory = findPathText(lineTax, ['CategoryCode']).trim().toUpperCase() || 'S';
    const vatRateMicro = safeParseMicro(findPathText(lineTax, ['RateApplicablePercent']) || '0', `Line[${id}]/RateApplicablePercent`, errors, 0n);
    const lineNetCents = safeParseMinor(
      findPathText(lineSettl, ['SpecifiedTradeSettlementLineMonetarySummation', 'LineTotalAmount']),
      decimals,
      `Line[${id}]/LineTotalAmount`,
      errors
    ) ?? 0n;

    return {
      id,
      name: name || description || `Item ${id}`,
      description,
      quantity: formatMicroTrimmed(qtyMicro, 0),
      qtyMicro,
      unitCode,
      unitPrice: formatMicroTrimmed(unitPriceMicro, 2),
      unitPriceMicro,
      baseQtyMicro: baseQtyMicro > 0n ? baseQtyMicro : 1_000_000n,
      vatCategory,
      vatRate: formatMicroTrimmed(vatRateMicro, 0),
      vatRateMicro,
      lineNetCents,
      lineNetAmount: formatMinorUnits(lineNetCents, decimals)
    };
  });

  const sumNode = findChild(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');
  const lineExtensionCents = safeParseMinor(findPathText(sumNode, ['LineTotalAmount']), decimals, 'HeaderSummation/LineTotalAmount', errors);
  const allowanceTotalCents = safeParseMinor(findPathText(sumNode, ['AllowanceTotalAmount']), decimals, 'HeaderSummation/AllowanceTotalAmount', errors) ?? 0n;
  const chargeTotalCents = safeParseMinor(findPathText(sumNode, ['ChargeTotalAmount']), decimals, 'HeaderSummation/ChargeTotalAmount', errors) ?? 0n;
  const taxExclusiveCents = safeParseMinor(findPathText(sumNode, ['TaxBasisTotalAmount']), decimals, 'HeaderSummation/TaxBasisTotalAmount', errors);
  const taxTotalAmtNodes = findChildren(sumNode, 'TaxTotalAmount');
  const matchingTaxTotalNode =
    taxTotalAmtNodes.find((n) => String(n.attrs?.currencyID || '').trim().toUpperCase() === currency) ||
    taxTotalAmtNodes.find((n) => !n.attrs?.currencyID) ||
    taxTotalAmtNodes[0] ||
    null;
  const declaredTaxCents = safeParseMinor(matchingTaxTotalNode?.text ?? '', decimals, 'HeaderSummation/TaxTotalAmount', errors);
  const taxInclusiveCents = safeParseMinor(findPathText(sumNode, ['GrandTotalAmount']), decimals, 'HeaderSummation/GrandTotalAmount', errors);
  const prepaidCents = safeParseMinor(findPathText(sumNode, ['TotalPrepaidAmount']), decimals, 'HeaderSummation/TotalPrepaidAmount', errors) ?? 0n;
  const roundingCents = safeParseMinor(findPathText(sumNode, ['RoundingAmount']), decimals, 'HeaderSummation/RoundingAmount', errors) ?? 0n;
  const payableCents = safeParseMinor(findPathText(sumNode, ['DuePayableAmount']), decimals, 'HeaderSummation/DuePayableAmount', errors);

  let profile = 'CII_D16B';
  if (customizationId.toLowerCase().includes('xrechnung')) profile = 'XRECHNUNG_CII';
  else if (customizationId.toLowerCase().includes('factur-x') || customizationId.toLowerCase().includes('zugferd')) profile = 'FACTURX_ZUGFERD';

  return finalizeAndValidateInvoice({
    sourceFile,
    syntax: sourceContainer === 'PDF' && !profile.includes('ZUGFERD') ? `ZUGFERD_${profile}` : profile,
    sourceContainer,
    documentType: isCreditNote ? 'CREDIT_NOTE' : 'INVOICE',
    typeCode,
    customizationId,
    profileId,
    invoiceNumber,
    issueDate,
    dueDate,
    currency,
    decimals,
    buyerReference,
    seller,
    buyer,
    payment,
    lines,
    taxSubtotals,
    rawTotals: {
      lineExtensionCents,
      allowanceTotalCents,
      chargeTotalCents,
      taxExclusiveCents,
      declaredTaxCents,
      taxInclusiveCents,
      prepaidCents,
      roundingCents,
      payableCents
    },
    errors,
    warnings
  });
}

function parseKsefDocument(root, sourceContainer, sourceFile) {
  const errors = [];
  const warnings = [];
  const hdr = findChild(root, 'Naglowek');
  const formNode = findChild(hdr, 'KodFormularza');
  const systemCode = String(formNode?.attrs?.kodSystemowy || formNode?.text || 'FA (2)').trim();
  const p1 = findChild(root, 'Podmiot1');
  const p2 = findChild(root, 'Podmiot2');
  const fa = findChild(root, 'Fa');
  if (!fa) {
    throw new Error('Malformed Polish KSeF XML: missing <Fa> body section');
  }

  const sellerCountry = findPathText(p1, ['Adres', 'KodKraju']).trim().toUpperCase() || 'PL';
  const sellerNip = findPathText(p1, ['DaneIdentyfikacyjne', 'NIP']).replace(/\s+/g, '');
  const sellerVatId = sellerNip ? (/^[A-Z]{2}/.test(sellerNip) ? sellerNip : `${sellerCountry}${sellerNip}`) : '';
  const seller = {
    name: findPathText(p1, ['DaneIdentyfikacyjne', 'Nazwa']).trim(),
    vatId: sellerVatId,
    legalId: sellerNip,
    endpointId: '',
    street: findPathText(p1, ['Adres', 'AdresL1']).trim(),
    city: findPathText(p1, ['Adres', 'AdresL2']).trim(),
    postalCode: '',
    countryCode: sellerCountry
  };

  const buyerCountry =
    findPathText(p2, ['DaneIdentyfikacyjne', 'KodUE']).trim().toUpperCase() ||
    findPathText(p2, ['Adres', 'KodKraju']).trim().toUpperCase() ||
    'PL';
  const buyerNip =
    findPathText(p2, ['DaneIdentyfikacyjne', 'NIP']).replace(/\s+/g, '') ||
    findPathText(p2, ['DaneIdentyfikacyjne', 'NrVatUE']).replace(/\s+/g, '');
  const buyerVatId = buyerNip ? (/^[A-Z]{2}/.test(buyerNip) ? buyerNip : `${buyerCountry}${buyerNip}`) : '';
  const buyer = {
    name: findPathText(p2, ['DaneIdentyfikacyjne', 'Nazwa']).trim(),
    vatId: buyerVatId,
    legalId: buyerNip,
    endpointId: '',
    street: findPathText(p2, ['Adres', 'AdresL1']).trim(),
    city: findPathText(p2, ['Adres', 'AdresL2']).trim(),
    postalCode: '',
    countryCode: buyerCountry
  };

  const currency = findPathText(fa, ['KodWaluty']).trim().toUpperCase() || 'PLN';
  const decimals = getCurrencyDecimals(currency);
  const issueDate = normalizeDateString(findPathText(fa, ['P_1']));
  const invoiceNumber = findPathText(fa, ['P_2']).trim();
  const rodzaj = findPathText(fa, ['RodzajFaktury']).trim().toUpperCase();
  const isCreditNote = rodzaj.startsWith('KOR');
  const dueDate = normalizeDateString(findPathText(fa, ['Platnosc', 'TerminPlatnosci', 'Termin']));
  const rawNrRb = findPathText(fa, ['Platnosc', 'RachunekBankowy', 'NrRB']).replace(/\s+/g, '').toUpperCase();
  const paymentIban = /^\d{26}$/.test(rawNrRb) ? `PL${rawNrRb}` : rawNrRb;
  const buyerReference = findPathText(fa, ['Zamowienie', 'NrZamowienia']).trim();

  const lines = [];
  const lineSubtotalsByRate = new Map();
  const wiersze = findChildren(fa, 'FaWiersz');
  for (let i = 0; i < wiersze.length; i++) {
    const w = wiersze[i];
    const lineId = findPathText(w, ['NrWierszaFa']).trim() || String(i + 1);
    const name = findPathText(w, ['P_7']).trim();
    const unitCode = findPathText(w, ['P_8A']).trim() || 'C62';
    const qtyRaw = findPathText(w, ['P_8B']).trim() || '1';
    const priceRaw = findPathText(w, ['P_9A']).trim() || '0';
    const netRaw = findPathText(w, ['P_11']).trim() || '0';
    const rateRaw = findPathText(w, ['P_12']).trim();

    const numericRateMatch = /^\d+(?:\.\d+)?$/.exec(rateRaw);
    const vatRateStr = numericRateMatch ? numericRateMatch[0] : '0';
    const vatCategory = numericRateMatch ? (vatRateStr === '0' ? 'Z' : 'S') : 'E';

    const qtyMicro = safeParseMicro(qtyRaw, `FaWiersz[${lineId}].P_8B`, errors, 1_000_000n);
    const unitPriceMicro = safeParseMicro(priceRaw, `FaWiersz[${lineId}].P_9A`, errors, 0n);
    const lineNetCents = safeParseMinor(netRaw, decimals, `FaWiersz[${lineId}].P_11`, errors) ?? 0n;
    const vatRateMicro = safeParseMicro(vatRateStr, `FaWiersz[${lineId}].P_12`, errors, 0n);

    lines.push({
      id: lineId,
      name,
      description: '',
      quantity: formatMicroTrimmed(qtyMicro, 0),
      unitCode,
      unitPrice: formatMicroTrimmed(unitPriceMicro, 2),
      lineNetAmount: formatMinorUnits(lineNetCents, decimals),
      vatCategory,
      vatRate: vatRateStr,
      qtyMicro,
      unitPriceMicro,
      baseQtyMicro: 1_000_000n,
      vatRateMicro,
      lineNetCents
    });

    const bucketKey = `${vatCategory}:${vatRateStr}`;
    const prev = lineSubtotalsByRate.get(bucketKey) || { categoryCode: vatCategory, rate: vatRateStr, rateMicro: vatRateMicro, taxableCents: 0n };
    prev.taxableCents += lineNetCents;
    lineSubtotalsByRate.set(bucketKey, prev);
  }

  const ksefBrackets = [
    { netTag: 'P_13_1', taxTag: 'P_14_1', rate: '23', cat: 'S' },
    { netTag: 'P_13_2', taxTag: 'P_14_2', rate: '8', cat: 'S' },
    { netTag: 'P_13_3', taxTag: 'P_14_3', rate: '5', cat: 'S' },
    { netTag: 'P_13_6_1', taxTag: null, rate: '0', cat: 'Z' },
    { netTag: 'P_13_6_2', taxTag: null, rate: '0', cat: 'K' },
    { netTag: 'P_13_6_3', taxTag: null, rate: '0', cat: 'G' },
    { netTag: 'P_13_7', taxTag: null, rate: '0', cat: 'E' },
    { netTag: 'P_13_8', taxTag: null, rate: '0', cat: 'O' },
    { netTag: 'P_13_9', taxTag: null, rate: '0', cat: 'AE' },
    { netTag: 'P_13_10', taxTag: null, rate: '0', cat: 'AE' }
  ];

  const taxSubtotals = [];
  let sumNetBrackets = 0n;
  let sumTaxBrackets = 0n;
  let hasExplicitBrackets = false;
  for (const br of ksefBrackets) {
    const netTxt = findPathText(fa, [br.netTag]).trim();
    if (!netTxt) continue;
    hasExplicitBrackets = true;
    const taxableCents = safeParseMinor(netTxt, decimals, br.netTag, errors) ?? 0n;
    const taxTxt = br.taxTag ? findPathText(fa, [br.taxTag]).trim() : '0.00';
    const taxAmtCents = br.taxTag && taxTxt ? (safeParseMinor(taxTxt, decimals, br.taxTag, errors) ?? 0n) : 0n;
    const rateMicro = safeParseMicro(br.rate, br.netTag, errors, 0n);
    sumNetBrackets += taxableCents;
    sumTaxBrackets += taxAmtCents;
    taxSubtotals.push({
      categoryCode: br.cat,
      rate: br.rate,
      taxableAmount: formatMinorUnits(taxableCents, decimals),
      taxAmount: formatMinorUnits(taxAmtCents, decimals),
      rateMicro,
      taxableCents,
      taxAmtCents
    });
  }

  if (!hasExplicitBrackets) {
    for (const bucket of lineSubtotalsByRate.values()) {
      const taxAmtCents = calculatePercentCents(bucket.taxableCents, bucket.rateMicro);
      sumNetBrackets += bucket.taxableCents;
      sumTaxBrackets += taxAmtCents;
      taxSubtotals.push({
        categoryCode: bucket.categoryCode,
        rate: bucket.rate,
        taxableAmount: formatMinorUnits(bucket.taxableCents, decimals),
        taxAmount: formatMinorUnits(taxAmtCents, decimals),
        rateMicro: bucket.rateMicro,
        taxableCents: bucket.taxableCents,
        taxAmtCents
      });
    }
  }

  const grossCents = safeParseMinor(findPathText(fa, ['P_15']), decimals, 'Fa.P_15', errors);

  return finalizeAndValidateInvoice({
    sourceFile,
    syntax: systemCode.includes('3') ? 'KSEF_FA_3' : 'KSEF_FA_2',
    sourceContainer,
    documentType: isCreditNote ? 'CREDIT_NOTE' : 'INVOICE',
    typeCode: isCreditNote ? '381' : '380',
    customizationId: systemCode,
    profileId: 'PL-KSEF',
    invoiceNumber,
    issueDate,
    dueDate,
    currency,
    decimals,
    buyerReference,
    seller,
    buyer,
    payment: {
      meansCode: findPathText(fa, ['Platnosc', 'FormaPlatnosci']).trim() || '58',
      paymentId: invoiceNumber,
      iban: paymentIban,
      bic: ''
    },
    lines,
    taxSubtotals,
    rawTotals: {
      lineExtensionCents: null,
      allowanceTotalCents: 0n,
      chargeTotalCents: 0n,
      taxExclusiveCents: sumNetBrackets,
      declaredTaxCents: sumTaxBrackets,
      taxInclusiveCents: grossCents,
      prepaidCents: 0n,
      roundingCents: 0n,
      payableCents: grossCents
    },
    errors,
    warnings
  });
}

function finalizeAndValidateInvoice(ctx) {
  const { errors, warnings, rawTotals, decimals } = ctx;

  if (!ctx.customizationId) {
    warnings.push({ code: 'BR-01', message: 'Specification identifier (CustomizationID / Guideline ID) is missing' });
  }
  if (!ctx.invoiceNumber) {
    errors.push({ code: 'BR-02', message: 'An Invoice shall have an Invoice number (BT-1)' });
  }
  if (!ctx.issueDate || !isValidIsoDate(ctx.issueDate)) {
    errors.push({ code: 'BR-03', message: `An Invoice shall have a valid YYYY-MM-DD issue date (found "${ctx.issueDate || ''}")` });
  }
  if (!/^[A-Z]{3}$/.test(ctx.currency)) {
    errors.push({ code: 'BR-05', message: `Invalid ISO 4217 currency code: "${ctx.currency}"` });
  }
  if (!ctx.seller.name) {
    errors.push({ code: 'BR-06', message: 'Seller name (BT-27) is mandatory' });
  }
  if (!ctx.buyer.name) {
    errors.push({ code: 'BR-07', message: 'Buyer name (BT-44) is mandatory' });
  }
  if (ctx.lines.length === 0) {
    errors.push({ code: 'BR-16', message: 'An Invoice shall have at least one Invoice line (BG-25)' });
  }
  if (ctx.syntax.includes('XRECHNUNG') && !ctx.buyerReference) {
    warnings.push({ code: 'BR-DE-15', message: 'XRechnung expects BuyerReference / Leitweg-ID (BT-10)' });
  }

  if (ctx.seller.vatId) {
    const sellerVatCheck = validateEuVatFormat(ctx.seller.vatId);
    if (!sellerVatCheck.valid) {
      warnings.push({ code: 'BR-VAT-SELLER', message: `Seller VAT ID check: ${sellerVatCheck.reason} (${ctx.seller.vatId})` });
    }
  }
  if (ctx.buyer.vatId) {
    const buyerVatCheck = validateEuVatFormat(ctx.buyer.vatId);
    if (!buyerVatCheck.valid) {
      warnings.push({ code: 'BR-VAT-BUYER', message: `Buyer VAT ID check: ${buyerVatCheck.reason} (${ctx.buyer.vatId})` });
    }
  }
  if (ctx.payment.iban) {
    const ibanCheck = validateIbanChecksum(ctx.payment.iban);
    if (!ibanCheck.valid) {
      errors.push({ code: 'BR-IBAN-01', message: `Payee IBAN failed MOD-97 checksum: ${ctx.payment.iban}` });
    }
  }

  let sumLinesCents = 0n;
  for (const line of ctx.lines) {
    sumLinesCents += line.lineNetCents;
    if (decimals === 2 && line.unitPriceMicro > 0n && line.qtyMicro !== 0n) {
      let lineNetMicro;
      if (line.baseQtyMicro === 1_000_000n) {
        lineNetMicro = multiplyMicro(line.unitPriceMicro, line.qtyMicro);
      } else {
        const product = line.unitPriceMicro * line.qtyMicro;
        const sign = product < 0n ? -1n : 1n;
        const absProd = product < 0n ? -product : product;
        const quot = absProd / line.baseQtyMicro;
        const rem = absProd % line.baseQtyMicro;
        lineNetMicro = sign * (rem * 2n >= line.baseQtyMicro ? quot + 1n : quot);
      }
      const expectedLineCents = roundMicroToCents(lineNetMicro);
      const diff = expectedLineCents > line.lineNetCents
        ? expectedLineCents - line.lineNetCents
        : line.lineNetCents - expectedLineCents;
      if (diff > 1n) {
        warnings.push({
          code: 'BR-CALC-LINE',
          message: `Line ${line.id}: qty * unitPrice = ${formatCents(expectedLineCents)}, declared = ${formatCents(line.lineNetCents)}`
        });
      }
    }
  }

  const lineExtensionCents = rawTotals.lineExtensionCents ?? sumLinesCents;
  if (rawTotals.lineExtensionCents !== null && rawTotals.lineExtensionCents !== sumLinesCents) {
    errors.push({
      code: 'BR-CO-10',
      message: `Sum of line net amounts (${formatMinorUnits(sumLinesCents, decimals)}) !== LineExtensionAmount (${formatMinorUnits(rawTotals.lineExtensionCents, decimals)})`
    });
  }

  const expectedTaxExclusiveCents = lineExtensionCents - rawTotals.allowanceTotalCents + rawTotals.chargeTotalCents;
  const taxExclusiveCents = rawTotals.taxExclusiveCents ?? expectedTaxExclusiveCents;
  if (rawTotals.taxExclusiveCents !== null && rawTotals.taxExclusiveCents !== expectedTaxExclusiveCents) {
    errors.push({
      code: 'BR-CO-13',
      message: `TaxExclusiveAmount (${formatMinorUnits(rawTotals.taxExclusiveCents, decimals)}) !== LineExtension - Allowances + Charges (${formatMinorUnits(expectedTaxExclusiveCents, decimals)})`
    });
  }

  let sumSubtotalsTaxCents = 0n;
  for (const sub of ctx.taxSubtotals) {
    sumSubtotalsTaxCents += sub.taxAmtCents;
    const expectedSubTax = calculatePercentCents(sub.taxableCents, sub.rateMicro);
    const diff = expectedSubTax > sub.taxAmtCents ? expectedSubTax - sub.taxAmtCents : sub.taxAmtCents - expectedSubTax;
    if (diff > 1n) {
      errors.push({
        code: 'BR-CO-17',
        message: `VAT subtotal (${sub.categoryCode} ${sub.rate}%): expected ${formatMinorUnits(expectedSubTax, decimals)} on basis ${formatMinorUnits(sub.taxableCents, decimals)}, found ${formatMinorUnits(sub.taxAmtCents, decimals)}`
      });
    }
  }

  const taxAmountCents = rawTotals.declaredTaxCents ?? sumSubtotalsTaxCents;
  if (ctx.taxSubtotals.length > 0 && rawTotals.declaredTaxCents !== null && rawTotals.declaredTaxCents !== sumSubtotalsTaxCents) {
    errors.push({
      code: 'BR-CO-14',
      message: `Invoice total VAT (${formatMinorUnits(rawTotals.declaredTaxCents, decimals)}) !== sum of VAT subtotals (${formatMinorUnits(sumSubtotalsTaxCents, decimals)})`
    });
  }

  const expectedTaxInclusiveCents = taxExclusiveCents + taxAmountCents;
  const taxInclusiveCents = rawTotals.taxInclusiveCents ?? expectedTaxInclusiveCents;
  if (rawTotals.taxInclusiveCents !== null && rawTotals.taxInclusiveCents !== expectedTaxInclusiveCents) {
    errors.push({
      code: 'BR-CO-15',
      message: `TaxInclusiveAmount (${formatMinorUnits(rawTotals.taxInclusiveCents, decimals)}) !== TaxExclusiveAmount + TaxAmount (${formatMinorUnits(expectedTaxInclusiveCents, decimals)})`
    });
  }

  const expectedPayableCents = taxInclusiveCents - rawTotals.prepaidCents + rawTotals.roundingCents;
  const payableCents = rawTotals.payableCents ?? expectedPayableCents;
  if (rawTotals.payableCents !== null && rawTotals.payableCents !== expectedPayableCents) {
    errors.push({
      code: 'BR-CO-16',
      message: `PayableAmount (${formatMinorUnits(rawTotals.payableCents, decimals)}) !== TaxInclusive - Prepaid + Rounding (${formatMinorUnits(expectedPayableCents, decimals)})`
    });
  }

  const cleanLines = ctx.lines.map(({ qtyMicro, unitPriceMicro, baseQtyMicro, vatRateMicro, lineNetCents, ...rest }) => rest);
  const cleanTaxSubtotals = ctx.taxSubtotals.map(({ rateMicro, taxableCents, taxAmtCents, ...rest }) => rest);

  return {
    sourceFile: ctx.sourceFile || '',
    syntax: ctx.syntax,
    sourceContainer: ctx.sourceContainer,
    documentType: ctx.documentType,
    typeCode: ctx.typeCode,
    customizationId: ctx.customizationId,
    profileId: ctx.profileId,
    invoiceNumber: ctx.invoiceNumber,
    issueDate: ctx.issueDate,
    dueDate: ctx.dueDate,
    currency: ctx.currency,
    buyerReference: ctx.buyerReference,
    seller: ctx.seller,
    buyer: ctx.buyer,
    payment: ctx.payment,
    totals: {
      lineExtensionAmount: formatMinorUnits(lineExtensionCents, decimals),
      allowanceTotalAmount: formatMinorUnits(rawTotals.allowanceTotalCents, decimals),
      chargeTotalAmount: formatMinorUnits(rawTotals.chargeTotalCents, decimals),
      taxExclusiveAmount: formatMinorUnits(taxExclusiveCents, decimals),
      taxAmount: formatMinorUnits(taxAmountCents, decimals),
      taxInclusiveAmount: formatMinorUnits(taxInclusiveCents, decimals),
      prepaidAmount: formatMinorUnits(rawTotals.prepaidCents, decimals),
      roundingAmount: formatMinorUnits(rawTotals.roundingCents, decimals),
      payableAmount: formatMinorUnits(payableCents, decimals)
    },
    taxSubtotals: cleanTaxSubtotals,
    lines: cleanLines,
    validation: {
      valid: errors.length === 0,
      errorCount: errors.length,
      warningCount: warnings.length,
      errors,
      warnings
    }
  };
}

export async function parseElectronicInvoice(rawInput, options = {}) {
  const fileName = options.fileName || '';
  let sourceContainer = 'XML';
  let xmlText;

  if (/\.pdf$/i.test(fileName) || isPdfBytes(rawInput)) {
    sourceContainer = 'PDF';
    xmlText = await extractEmbeddedXmlFromPdf(rawInput);
  } else {
    xmlText = rawInput instanceof Uint8Array || rawInput instanceof ArrayBuffer
      ? utf8Decoder.decode(toUint8(rawInput))
      : String(rawInput ?? '');
  }

  const root = parseSafeXml(xmlText, options.xmlLimits);
  if (root.localName === 'Invoice' || root.localName === 'CreditNote') {
    return parseUblDocument(root, sourceContainer, fileName);
  }
  if (root.localName === 'CrossIndustryInvoice') {
    return parseCiiDocument(root, sourceContainer, fileName);
  }
  if (root.localName === 'Faktura') {
    return parseKsefDocument(root, sourceContainer, fileName);
  }
  throw new Error(`Unsupported e-invoice root element <${root.name}> (expected UBL Invoice/CreditNote, CrossIndustryInvoice, or KSeF Faktura)`);
}
