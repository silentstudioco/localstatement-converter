/**
 * Deterministic 100% Isomorphic OFX (1.x SGML & 2.x XML), QFX, and QIF Bank/Card Statement Parser.
 * Uses exact BigInt minor-unit arithmetic (zero parseFloat), enforces xml-safe XXE protection,
 * deduplicates transactions by FITID, and verifies opening/closing ledger reconciliation.
 */

import {
  getCurrencyDecimals,
  parseMinorUnits,
  formatMinorUnits,
  reconcileBalances,
  validateIbanChecksum
} from './money.mjs';
import {
  DEFAULT_XML_LIMITS,
  decodeXmlEntities,
  parseSafeXml,
  findChild
} from './xml-safe.mjs';

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const FORBIDDEN_DTD_RE = /<!\s*(DOCTYPE|ENTITY|ELEMENT|ATTLIST)\b/i;

function toText(rawInput, maxBytes = DEFAULT_XML_LIMITS.maxBytes) {
  if (rawInput instanceof Uint8Array) {
    if (rawInput.byteLength > maxBytes) {
      throw new Error(`Statement exceeds maximum allowed size (${rawInput.byteLength} > ${maxBytes} bytes)`);
    }
    return utf8Decoder.decode(rawInput);
  }
  if (rawInput instanceof ArrayBuffer) {
    if (rawInput.byteLength > maxBytes) {
      throw new Error(`Statement exceeds maximum allowed size (${rawInput.byteLength} > ${maxBytes} bytes)`);
    }
    return utf8Decoder.decode(new Uint8Array(rawInput));
  }
  const str = String(rawInput ?? '');
  const byteLength = utf8Encoder.encode(str).byteLength;
  if (byteLength > maxBytes) {
    throw new Error(`Statement exceeds maximum allowed size (${byteLength} > ${maxBytes} bytes)`);
  }
  return str;
}

export function assertNoOfxDtdOrXxe(text) {
  if (FORBIDDEN_DTD_RE.test(text)) {
    throw new Error('Security violation: XML DOCTYPE and ENTITY declarations are forbidden (XXE protection)');
  }
}

export function isOfxText(cleaned) {
  if (!cleaned) return false;
  if (/^OFXHEADER\s*:/im.test(cleaned)) return true;
  if (/^<\?OFX\b/im.test(cleaned)) return true;
  if (/<OFX[\s>]/i.test(cleaned) && /<(?:BANKMSGSRSV1|CREDITCARDMSGSRSV1|STMTRS|CCSTMTRS)\b/i.test(cleaned)) {
    return true;
  }
  return false;
}

export function isQifText(cleaned) {
  if (!cleaned) return false;
  return /^!(?:Type\s*:\s*(?:Bank|CCard|Cash|Oth\s+[AL]|Invst)|Account\b)/im.test(cleaned);
}

export function normalizeAmountToken(raw, scaleDecimals = 2) {
  let s = String(raw ?? '').trim().replace(/[\s\u00A0']/g, '');
  if (!s) throw new Error('Empty monetary value');
  let neg = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    neg = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/^[$\u20AC\u00A3\u00A5]/, '');
  if (s.startsWith('-')) {
    neg = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const parts = s.split(',');
    if (parts.length > 2) {
      s = parts.join('');
    } else if (scaleDecimals !== 3 && parts[1].length === 3 && /^[1-9]\d{0,2}$/.test(parts[0])) {
      s = `${parts[0]}${parts[1]}`;
    } else {
      s = `${parts[0]}.${parts[1]}`;
    }
  } else if (lastDot !== -1) {
    const parts = s.split('.');
    if (parts.length > 2) {
      const dec = parts.pop();
      s = `${parts.join('')}.${dec}`;
    }
  }
  return `${neg ? '-' : ''}${s}`;
}

export function parseOfxDate(raw) {
  const str = String(raw ?? '').trim();
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(str);
  if (!m) return '';
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function expandTwoDigitYear(yy) {
  const n = Number(yy);
  return n >= 70 ? 1900 + n : 2000 + n;
}

export function parseQifDate(raw, { dateOrder = 'AUTO' } = {}) {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(str);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(str);
  if (compact) {
    return `${compact[1]}-${compact[2]}-${compact[3]}`;
  }
  // Legacy desktop ledger apostrophe year format: MM/DD'YY, MM/DD'YYYY, or DD/MM'YY
  const qMatch = /^(\d{1,2})[/.\-](\d{1,2})(?:[/.\-']|\s*')(\d{2,4})$/.exec(str);
  if (!qMatch) return '';
  const a = Number(qMatch[1]);
  const b = Number(qMatch[2]);
  const yRaw = qMatch[3];
  const year = yRaw.length === 2 ? expandTwoDigitYear(yRaw) : Number(yRaw);
  let month;
  let day;
  const sep = str.includes('.') ? 'DMY' : dateOrder;
  if (a > 12 && b <= 12) {
    day = a;
    month = b;
  } else if (b > 12 && a <= 12) {
    month = a;
    day = b;
  } else if (sep === 'DMY') {
    day = a;
    month = b;
  } else {
    month = a;
    day = b;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const OFX_CONTAINER_TAGS = new Set([
  'OFX', 'SIGNONMSGSRSV1', 'SONRS', 'STATUS', 'FI',
  'BANKMSGSRSV1', 'STMTTRNRS', 'STMTRS',
  'CREDITCARDMSGSRSV1', 'CCSTMTTRNRS', 'CCSTMTRS',
  'BANKACCTFROM', 'CCACCTFROM', 'BANKACCTTO', 'CCACCTTO',
  'BANKTRANLIST', 'STMTTRN', 'PAYEE', 'CURRENCY', 'ORIGCURRENCY',
  'LEDGERBAL', 'AVAILBAL', 'BALLIST', 'BAL'
]);

export function convertOfxSgmlToXml(rawText) {
  const cleaned = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  assertNoOfxDtdOrXxe(cleaned);

  const withoutComments = cleaned.replace(/<!--[\s\S]*?-->/g, '');
  if (/<!/.test(withoutComments)) {
    throw new Error('Security violation: XML markup declarations (<!...>) are forbidden (XXE protection)');
  }

  const ofxIdx = withoutComments.search(/<OFX[\s>]/i);
  if (ofxIdx === -1) {
    throw new Error('Missing <OFX> root element in OFX/QFX statement');
  }
  const body = withoutComments.slice(ofxIdx);
  if (/<\/STMTRS>|<\/CCSTMTRS>|<\/STMTTRN>/i.test(body) && /^\s*<\?xml/i.test(withoutComments)) {
    return withoutComments.trim();
  }

  const tokenRe = /<\/?[A-Za-z0-9_.]+>|[^<]+/g;
  const out = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const stack = [];
  let pendingLeaf = null;
  let pendingText = '';

  const flushLeaf = () => {
    if (!pendingLeaf) return;
    const val = decodeXmlEntities(pendingText.trim())
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    out.push(`<${pendingLeaf}>${val}</${pendingLeaf}>`);
    pendingLeaf = null;
    pendingText = '';
  };

  let m;
  while ((m = tokenRe.exec(body)) !== null) {
    const tok = m[0];
    if (tok.startsWith('</')) {
      flushLeaf();
      const closeName = tok.slice(2, -1).trim().toUpperCase();
      if (stack.length > 0 && stack[stack.length - 1] === closeName) {
        stack.pop();
        out.push(`</${closeName}>`);
      } else {
        const idx = stack.lastIndexOf(closeName);
        if (idx !== -1) {
          while (stack.length > idx) {
            const popped = stack.pop();
            out.push(`</${popped}>`);
          }
        }
      }
    } else if (tok.startsWith('<')) {
      flushLeaf();
      const openName = tok.slice(1, -1).trim().toUpperCase();
      if (OFX_CONTAINER_TAGS.has(openName)) {
        if ((openName === 'STMTTRN' || openName === 'BAL') && stack[stack.length - 1] === openName) {
          stack.pop();
          out.push(`</${openName}>`);
        }
        stack.push(openName);
        out.push(`<${openName}>`);
      } else {
        pendingLeaf = openName;
        pendingText = '';
      }
    } else if (pendingLeaf) {
      pendingText += tok;
    }
  }
  flushLeaf();
  while (stack.length > 0) {
    out.push(`</${stack.pop()}>`);
  }
  return out.join('');
}

function findFirstCI(node, nameUpper) {
  if (!node) return null;
  return (node.children || []).find((c) => c.localName.toUpperCase() === nameUpper) || null;
}

function findAllCI(node, nameUpper) {
  if (!node) return [];
  return (node.children || []).filter((c) => c.localName.toUpperCase() === nameUpper);
}

function textCI(node, pathNames) {
  let cur = node;
  for (const p of pathNames) {
    cur = findFirstCI(cur, p.toUpperCase());
    if (!cur) return '';
  }
  return (cur.text || '').trim();
}

function collectStmtResponses(ofxRoot) {
  const list = [];
  for (const bankMsgs of findAllCI(ofxRoot, 'BANKMSGSRSV1')) {
    for (const trnRs of findAllCI(bankMsgs, 'STMTTRNRS')) {
      const trnUid = textCI(trnRs, ['TRNUID']);
      for (const rs of findAllCI(trnRs, 'STMTRS')) {
        list.push({ kind: 'BANK', trnUid, node: rs });
      }
    }
    for (const rs of findAllCI(bankMsgs, 'STMTRS')) {
      list.push({ kind: 'BANK', trnUid: '', node: rs });
    }
  }
  for (const ccMsgs of findAllCI(ofxRoot, 'CREDITCARDMSGSRSV1')) {
    for (const trnRs of findAllCI(ccMsgs, 'CCSTMTTRNRS')) {
      const trnUid = textCI(trnRs, ['TRNUID']);
      for (const rs of findAllCI(trnRs, 'CCSTMTRS')) {
        list.push({ kind: 'CCARD', trnUid, node: rs });
      }
    }
    for (const rs of findAllCI(ccMsgs, 'CCSTMTRS')) {
      list.push({ kind: 'CCARD', trnUid: '', node: rs });
    }
  }
  return list;
}

function extractBallistOpeningMinor(stmtNode, decimals) {
  const balList = findFirstCI(stmtNode, 'BALLIST');
  if (!balList) return null;
  for (const bal of findAllCI(balList, 'BAL')) {
    const name = textCI(bal, ['NAME']);
    const desc = textCI(bal, ['DESC']);
    const val = textCI(bal, ['VALUE']);
    if (val && /^(OPEN|OPENING|OPBD|PRCD|BEGIN|START)/i.test(`${name} ${desc}`.trim())) {
      return parseMinorUnits(normalizeAmountToken(val, decimals), decimals, { allowRoundHalfUp: true });
    }
  }
  return null;
}

export function parseOfx(rawInput, options = {}) {
  const text = toText(rawInput, options.xmlLimits?.maxBytes);
  assertNoOfxDtdOrXxe(text);

  const sourceFile = options.fileName || '';
  const isQfx = String(options.format || '').toUpperCase() === 'QFX' || /\.qfx$/i.test(sourceFile);
  const isXml2 =
    /^\s*<\?xml/i.test(text) ||
    /^\s*<\?OFX[^>]*OFXHEADER\s*=\s*"200"/im.test(text) ||
    (/<\/OFX>/i.test(text) && /<\/(?:TRNAMT|FITID|DTPOSTED|BALAMT|CURDEF)>/i.test(text));

  const xmlText = isXml2 && /<\/OFX>/i.test(text) && /^\s*<\?xml/i.test(text.replace(/<\?OFX[^>]*\?>/gi, '').trim())
    ? text.replace(/<\?OFX[^>]*\?>/gi, '').trim()
    : convertOfxSgmlToXml(text.replace(/<\?OFX[^>]*\?>/gi, ''));

  const root = parseSafeXml(xmlText, options.xmlLimits);
  const ofxRoot = root.localName.toUpperCase() === 'OFX' ? root : (findChild(root, 'OFX') || root);
  const formatCode = isQfx ? 'QFX' : 'OFX';
  const schemaVersion = isXml2 ? `${formatCode}-2.x-XML` : `${formatCode}-1.x-SGML`;
  const orgName = textCI(ofxRoot, ['SIGNONMSGSRSV1', 'SONRS', 'FI', 'ORG']);
  const dtServer = textCI(ofxRoot, ['SIGNONMSGSRSV1', 'SONRS', 'DTSERVER']);
  const responses = collectStmtResponses(ofxRoot);
  if (responses.length === 0) {
    throw new Error('OFX/QFX document contains zero <STMTRS> or <CCSTMTRS> statement blocks');
  }

  const deduplicateFitId = options.deduplicateFitId !== false;
  const seenFitIdsByAccount = new Map();

  const statements = responses.map(({ kind, trnUid, node }, idx) => {
    const currency = (textCI(node, ['CURDEF']) || options.defaultCurrency || 'EUR').toUpperCase();
    const decimals = getCurrencyDecimals(currency);
    const acctFrom = kind === 'CCARD' ? findFirstCI(node, 'CCACCTFROM') : findFirstCI(node, 'BANKACCTFROM');
    const bankId = textCI(acctFrom, ['BANKID']);
    const acctIdRaw = textCI(acctFrom, ['ACCTID']).replace(/\s+/g, '');
    const acctClean = acctIdRaw.toUpperCase();
    const accountIban = acctClean || bankId || `${formatCode}-ACCT-${idx + 1}`;
    const ibanCheck = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(accountIban) ? validateIbanChecksum(accountIban) : null;

    const acctKey = `${kind}:${accountIban}`;
    if (!seenFitIdsByAccount.has(acctKey)) {
      seenFitIdsByAccount.set(acctKey, new Set());
    }
    const seenFitIds = seenFitIdsByAccount.get(acctKey);

    const tranList = findFirstCI(node, 'BANKTRANLIST');
    const dtStart = parseOfxDate(textCI(tranList, ['DTSTART']));
    const dtEnd = parseOfxDate(textCI(tranList, ['DTEND']));
    const ledgerBalNode = findFirstCI(node, 'LEDGERBAL');
    const balAmtStr = textCI(ledgerBalNode, ['BALAMT']);
    const dtAsOf = parseOfxDate(textCI(ledgerBalNode, ['DTASOF']));

    const hasLedgerBal = balAmtStr !== '';
    const declaredClosingMinor = hasLedgerBal
      ? parseMinorUnits(normalizeAmountToken(balAmtStr, decimals), decimals, { allowRoundHalfUp: true })
      : null;

    let totalCreditsMinor = 0n;
    let totalDebitsMinor = 0n;
    let duplicateFitIdCount = 0;
    const warnings = [];
    const trnNodes = findAllCI(tranList, 'STMTTRN');
    const transactions = [];

    for (const trn of trnNodes) {
      const fitId = textCI(trn, ['FITID']);
      if (deduplicateFitId && fitId) {
        if (seenFitIds.has(fitId)) {
          duplicateFitIdCount += 1;
          continue;
        }
        seenFitIds.add(fitId);
      }

      const trnType = (textCI(trn, ['TRNTYPE']) || 'OTHER').toUpperCase();
      const bookingDate = parseOfxDate(textCI(trn, ['DTPOSTED'])) || dtEnd || dtAsOf;
      const valueDate = parseOfxDate(textCI(trn, ['DTUSER'])) || parseOfxDate(textCI(trn, ['DTAVAIL'])) || bookingDate;
      const rawAmt = normalizeAmountToken(textCI(trn, ['TRNAMT']) || '0', decimals);
      const signedMinor = parseMinorUnits(rawAmt, decimals, { allowRoundHalfUp: true });
      const isDebit = signedMinor < 0n || (signedMinor === 0n && /^(DEBIT|CHECK|ATM|POS|FEE|SRVCHG|PAYMENT|XFER|REPEATPMT)$/.test(trnType));
      const absMinor = signedMinor < 0n ? -signedMinor : signedMinor;

      if (isDebit) totalDebitsMinor += absMinor;
      else totalCreditsMinor += absMinor;

      const checkNum = textCI(trn, ['CHECKNUM']);
      const refNum = textCI(trn, ['REFNUM']);
      const name = textCI(trn, ['NAME']) || textCI(trn, ['PAYEE', 'NAME']);
      const memo = textCI(trn, ['MEMO']);
      const payeeAcct = textCI(trn, ['BANKACCTTO', 'ACCTID']) || textCI(trn, ['CCACCTTO', 'ACCTID']);

      transactions.push({
        sourceFile,
        statementId: trnUid || `${formatCode}-${idx + 1}`,
        format: formatCode,
        accountIban,
        sequence: transactions.length + 1,
        bookingDate,
        valueDate,
        direction: isDebit ? 'DEBIT' : 'CREDIT',
        isReversal: false,
        amountMinor: absMinor,
        signedAmountMinor: isDebit ? -absMinor : absMinor,
        decimals,
        amount: formatMinorUnits(absMinor, decimals),
        signedAmount: formatMinorUnits(isDebit ? -absMinor : absMinor, decimals),
        currency,
        counterpartyName: name,
        counterpartyIban: payeeAcct.replace(/\s+/g, '').toUpperCase(),
        counterpartyBic: textCI(trn, ['BANKACCTTO', 'BANKID']),
        endToEndId: refNum || checkNum,
        uetr: '',
        mandateId: '',
        bankReference: fitId,
        bankTxCode: trnType,
        structuredReference: checkNum ? `CHK-${checkNum}` : '',
        remittanceInfo: memo || name
      });
    }

    if (duplicateFitIdCount > 0) {
      warnings.push(`Deduplicated ${duplicateFitIdCount} duplicate transaction(s) by FITID`);
    }

    const explicitOpening = options.openingBalanceMinor !== undefined && options.openingBalanceMinor !== null
      ? BigInt(options.openingBalanceMinor)
      : options.openingBalance !== undefined && options.openingBalance !== null && String(options.openingBalance).trim() !== ''
        ? parseMinorUnits(normalizeAmountToken(options.openingBalance, decimals), decimals, { allowRoundHalfUp: true })
        : extractBallistOpeningMinor(node, decimals);

    const openingDerived = explicitOpening === null && declaredClosingMinor !== null;
    const openingMinor = explicitOpening !== null
      ? explicitOpening
      : (declaredClosingMinor !== null ? declaredClosingMinor - totalCreditsMinor + totalDebitsMinor : 0n);

    if (!hasLedgerBal) {
      warnings.push('Missing <LEDGERBAL><BALAMT> closing balance in OFX/QFX statement');
    }

    const recon = reconcileBalances(openingMinor, totalCreditsMinor, totalDebitsMinor, declaredClosingMinor);
    if (!recon.reconciled) {
      warnings.push(
        `Control balance mismatch: computed Closing = ${formatMinorUnits(recon.computedClosingMinor, decimals)}, declared LEDGERBAL = ${formatMinorUnits(recon.declaredClosingMinor, decimals)}`
      );
    }

    return {
      sourceFile,
      format: formatCode,
      schemaVersion,
      messageId: trnUid || `${formatCode}-${idx + 1}`,
      creationDateTime: dtServer,
      statementId: trnUid || `${formatCode}-${idx + 1}`,
      sequenceNumber: String(idx + 1),
      accountOwnerName: orgName,
      accountIban,
      accountIbanValid: ibanCheck ? ibanCheck.valid : null,
      bankBic: bankId,
      currency,
      decimals,
      openingDate: dtStart || transactions[0]?.bookingDate || '',
      closingDate: dtEnd || dtAsOf || transactions.at(-1)?.bookingDate || '',
      openingDerived,
      openingBalanceMinor: openingMinor,
      totalCreditsMinor,
      totalDebitsMinor,
      computedClosingBalanceMinor: recon.computedClosingMinor,
      closingBalanceMinor: recon.declaredClosingMinor,
      balanceDifferenceMinor: recon.differenceMinor,
      openingBalance: formatMinorUnits(openingMinor, decimals),
      totalCredits: formatMinorUnits(totalCreditsMinor, decimals),
      totalDebits: formatMinorUnits(totalDebitsMinor, decimals),
      computedClosingBalance: formatMinorUnits(recon.computedClosingMinor, decimals),
      closingBalance: formatMinorUnits(recon.declaredClosingMinor, decimals),
      balanceDifference: formatMinorUnits(recon.differenceMinor, decimals),
      reconciled: Boolean(hasLedgerBal && recon.reconciled),
      skippedPendingCount: 0,
      duplicateFitIdCount,
      warnings,
      transactionCount: transactions.length,
      transactions
    };
  });

  return {
    format: formatCode,
    schemaVersion,
    statementCount: statements.length,
    allReconciled: statements.every((s) => s.reconciled),
    statements
  };
}

export function deduplicateStatementsByFitId(statements = []) {
  const seenByAccount = new Map();
  return statements.map((stmt) => {
    if (!stmt || (stmt.format !== 'OFX' && stmt.format !== 'QFX') || !Array.isArray(stmt.transactions)) {
      return stmt;
    }
    const key = `${stmt.accountIban || ''}:${stmt.currency || 'EUR'}`;
    if (!seenByAccount.has(key)) {
      seenByAccount.set(key, new Set());
    }
    const seen = seenByAccount.get(key);
    let removed = 0;
    let credits = 0n;
    let debits = 0n;
    const kept = [];

    for (const tx of stmt.transactions) {
      const fitId = String(tx.bankReference || '').trim();
      if (fitId) {
        if (seen.has(fitId)) {
          removed += 1;
          continue;
        }
        seen.add(fitId);
      }
      const absMinor = BigInt(tx.amountMinor ?? 0n);
      if (tx.direction === 'DEBIT') debits += absMinor;
      else credits += absMinor;
      kept.push({ ...tx, sequence: kept.length + 1 });
    }

    if (removed === 0) {
      return stmt;
    }

    const decimals = stmt.decimals ?? getCurrencyDecimals(stmt.currency || 'EUR');
    const hasDeclaredClosing = stmt.closingBalanceMinor !== undefined && stmt.closingBalanceMinor !== null;
    const declaredClosing = hasDeclaredClosing ? BigInt(stmt.closingBalanceMinor) : null;
    const openingMinor = stmt.openingDerived && declaredClosing !== null
      ? declaredClosing - credits + debits
      : BigInt(stmt.openingBalanceMinor ?? 0n);
    const recon = reconcileBalances(openingMinor, credits, debits, declaredClosing);
    const warnings = [
      ...(stmt.warnings || []),
      `Deduplicated ${removed} overlapping transaction(s) by FITID across batch files`
    ];

    return {
      ...stmt,
      openingBalanceMinor: openingMinor,
      totalCreditsMinor: credits,
      totalDebitsMinor: debits,
      computedClosingBalanceMinor: recon.computedClosingMinor,
      closingBalanceMinor: recon.declaredClosingMinor,
      balanceDifferenceMinor: recon.differenceMinor,
      openingBalance: formatMinorUnits(openingMinor, decimals),
      totalCredits: formatMinorUnits(credits, decimals),
      totalDebits: formatMinorUnits(debits, decimals),
      computedClosingBalance: formatMinorUnits(recon.computedClosingMinor, decimals),
      closingBalance: formatMinorUnits(recon.declaredClosingMinor, decimals),
      balanceDifference: formatMinorUnits(recon.differenceMinor, decimals),
      reconciled: Boolean(hasDeclaredClosing ? recon.reconciled : stmt.reconciled),
      duplicateFitIdCount: (stmt.duplicateFitIdCount || 0) + removed,
      warnings,
      transactionCount: kept.length,
      transactions: kept
    };
  });
}

export function parseQif(rawInput, options = {}) {
  const text = toText(rawInput, options.xmlLimits?.maxBytes);
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = cleaned.split(/\r?\n/);
  const currency = String(options.currency || 'EUR').toUpperCase();
  const decimals = getCurrencyDecimals(currency);
  const sourceFile = options.fileName || '';

  let accountName = '';
  let qifType = 'Bank';
  let inAccountHeader = false;
  let headerClosingRaw = '';
  const rawRecords = [];
  let current = {};

  const pushCurrent = () => {
    if (Object.keys(current).length > 0) {
      rawRecords.push(current);
      current = {};
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;
    if (line.startsWith('!')) {
      pushCurrent();
      const hdr = line.trim();
      if (/^!Account\b/i.test(hdr)) {
        inAccountHeader = true;
      } else if (/^!Type\s*:/i.test(hdr)) {
        inAccountHeader = false;
        qifType = hdr.split(':')[1]?.trim() || 'Bank';
      } else {
        inAccountHeader = false;
      }
      continue;
    }
    if (line.trim() === '^') {
      if (inAccountHeader) {
        inAccountHeader = false;
      } else {
        pushCurrent();
      }
      continue;
    }
    const code = line[0];
    const val = line.slice(1).trim();
    if (inAccountHeader) {
      if (code === 'N' && val) accountName = val;
      if ((code === 'B' || code === '$') && val) headerClosingRaw = val;
      continue;
    }
    if (code === 'A') {
      current.A = current.A ? `${current.A}, ${val}` : val;
    } else {
      current[code] = val;
    }
  }
  if (!inAccountHeader) pushCurrent();

  if (rawRecords.length === 0 && !isQifText(cleaned)) {
    throw new Error('QIF document contains zero transactions');
  }

  let dateOrder = options.dateOrder || 'AUTO';
  if (dateOrder === 'AUTO') {
    for (const r of rawRecords) {
      const m = /^(\d{1,2})[/.\-](\d{1,2})/.exec(String(r.D || '').trim());
      if (m) {
        const first = Number(m[1]);
        const second = Number(m[2]);
        if (first > 12 && second <= 12) { dateOrder = 'DMY'; break; }
        if (second > 12 && first <= 12) { dateOrder = 'MDY'; break; }
      }
    }
    if (dateOrder === 'AUTO') dateOrder = 'MDY';
  }

  let openingMinor = 0n;
  let hasOpeningEntry = false;
  let openingDate = '';
  let recordClosingMinor = null;
  let totalCreditsMinor = 0n;
  let totalDebitsMinor = 0n;
  const transactions = [];
  const accountIban = accountName ? accountName.replace(/\s+/g, ' ').trim() : `QIF-${qifType.toUpperCase()}`;
  const ibanClean = accountIban.replace(/\s+/g, '').toUpperCase();
  const ibanCheck = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(ibanClean) ? validateIbanChecksum(ibanClean) : null;
  const statementId = `QIF-${qifType.toUpperCase()}-1`;

  for (const rec of rawRecords) {
    const rawAmtStr = rec.T ?? rec.U ?? '';
    if (!rawAmtStr && !rec.D && !rec.P && !rec.M) continue;
    const bookingDate = parseQifDate(rec.D || '', { dateOrder });
    const signedMinor = rawAmtStr
      ? parseMinorUnits(normalizeAmountToken(rawAmtStr, decimals), decimals, { allowRoundHalfUp: true })
      : 0n;
    const payee = rec.P || '';
    const memo = rec.M || '';
    const category = rec.L || '';

    if (
      transactions.length === 0 &&
      !hasOpeningEntry &&
      (/^(opening balance|initial balance|anfangssaldo|pradinis likutis)$/i.test(payee.trim()) ||
        (/^\[.*\]$/.test(category.trim()) && /opening balance/i.test(`${payee} ${memo}`)))
    ) {
      openingMinor = signedMinor;
      hasOpeningEntry = true;
      openingDate = bookingDate;
      continue;
    }

    if (/^(closing balance|ending balance|schlusssaldo|galutinis likutis)$/i.test(payee.trim())) {
      recordClosingMinor = signedMinor;
      continue;
    }

    const isDebit = signedMinor < 0n;
    const absMinor = isDebit ? -signedMinor : signedMinor;
    if (isDebit) totalDebitsMinor += absMinor;
    else totalCreditsMinor += absMinor;

    const refNum = rec.N || '';
    const remParts = [memo, category ? `Category: ${category}` : ''].filter(Boolean);

    transactions.push({
      sourceFile,
      statementId,
      format: 'QIF',
      accountIban: ibanCheck?.valid ? ibanClean : accountIban,
      sequence: transactions.length + 1,
      bookingDate,
      valueDate: bookingDate,
      direction: isDebit ? 'DEBIT' : 'CREDIT',
      isReversal: false,
      amountMinor: absMinor,
      signedAmountMinor: signedMinor,
      decimals,
      amount: formatMinorUnits(absMinor, decimals),
      signedAmount: formatMinorUnits(signedMinor, decimals),
      currency,
      counterpartyName: payee,
      counterpartyIban: '',
      counterpartyBic: '',
      endToEndId: refNum,
      uetr: '',
      mandateId: '',
      bankReference: refNum,
      bankTxCode: qifType.toUpperCase(),
      structuredReference: category,
      remittanceInfo: remParts.join(' | ') || payee
    });
  }

  const declaredClosing =
    options.closingBalanceMinor !== undefined && options.closingBalanceMinor !== null
      ? BigInt(options.closingBalanceMinor)
      : options.closingBalance !== undefined && options.closingBalance !== null && String(options.closingBalance).trim() !== ''
        ? parseMinorUnits(normalizeAmountToken(options.closingBalance, decimals), decimals, { allowRoundHalfUp: true })
        : headerClosingRaw
          ? parseMinorUnits(normalizeAmountToken(headerClosingRaw, decimals), decimals, { allowRoundHalfUp: true })
          : recordClosingMinor;

  const recon = reconcileBalances(openingMinor, totalCreditsMinor, totalDebitsMinor, declaredClosing);
  const isReconciled = declaredClosing === null ? true : recon.reconciled;
  const warnings = [];
  if (!hasOpeningEntry && declaredClosing === null) {
    warnings.push('QIF format carries no closing ledger balance tag; closing balance computed mathematically from entries');
  }
  if (declaredClosing !== null && !recon.reconciled) {
    warnings.push(
      `Control balance mismatch: computed Closing = ${formatMinorUnits(recon.computedClosingMinor, decimals)}, declared Closing = ${formatMinorUnits(recon.declaredClosingMinor, decimals)}`
    );
  }

  const stmt = {
    sourceFile,
    format: 'QIF',
    schemaVersion: `QIF-${qifType}`,
    messageId: statementId,
    creationDateTime: '',
    statementId,
    sequenceNumber: '1',
    accountOwnerName: accountName,
    accountIban: ibanCheck?.valid ? ibanClean : accountIban,
    accountIbanValid: ibanCheck ? ibanCheck.valid : null,
    bankBic: '',
    currency,
    decimals,
    openingDate: openingDate || transactions[0]?.bookingDate || '',
    closingDate: transactions.at(-1)?.bookingDate || openingDate || '',
    openingBalanceMinor: openingMinor,
    totalCreditsMinor,
    totalDebitsMinor,
    computedClosingBalanceMinor: recon.computedClosingMinor,
    closingBalanceMinor: recon.declaredClosingMinor,
    balanceDifferenceMinor: recon.differenceMinor,
    openingBalance: formatMinorUnits(openingMinor, decimals),
    totalCredits: formatMinorUnits(totalCreditsMinor, decimals),
    totalDebits: formatMinorUnits(totalDebitsMinor, decimals),
    computedClosingBalance: formatMinorUnits(recon.computedClosingMinor, decimals),
    closingBalance: formatMinorUnits(recon.declaredClosingMinor, decimals),
    balanceDifference: formatMinorUnits(recon.differenceMinor, decimals),
    reconciled: isReconciled,
    skippedPendingCount: 0,
    duplicateFitIdCount: 0,
    warnings,
    transactionCount: transactions.length,
    transactions
  };

  return {
    format: 'QIF',
    schemaVersion: `QIF-${qifType}`,
    statementCount: 1,
    allReconciled: stmt.reconciled,
    statements: [stmt]
  };
}
