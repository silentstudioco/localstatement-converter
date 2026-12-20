/**
 * Deterministic ISO 20022 CAMT.053 (001.02 & 001.08+) and SWIFT MT940 (.sta / .mt940)
 * parser with exact BigInt minor-unit arithmetic and opening/closing balance reconciliation.
 *
 * 100% isomorphic (Browser, Web Worker, Node 24) - zero network or Node builtin dependencies.
 */

import {
  getCurrencyDecimals,
  parseMinorUnits,
  formatMinorUnits,
  reconcileBalances,
  validateIbanChecksum
} from './money.mjs';
import {
  parseSafeXml,
  findChild,
  findChildren,
  findPathNode,
  findPathText
} from './xml-safe.mjs';
import {
  isOfxText,
  isQifText,
  parseOfx,
  parseQif
} from './ofx-qif-parser.mjs';

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

function toTextInput(rawInput) {
  if (rawInput instanceof Uint8Array) return utf8Decoder.decode(rawInput);
  if (rawInput instanceof ArrayBuffer) return utf8Decoder.decode(new Uint8Array(rawInput));
  return String(rawInput ?? '');
}

export function detectStatementFormat(rawInput, fileName = '') {
  const text = toTextInput(rawInput);
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1).trim() : text.trim();
  if (!cleaned) {
    throw new Error('Bank statement input is empty');
  }
  if (isOfxText(cleaned)) {
    return /\.qfx$/i.test(String(fileName || '')) ? 'QFX' : 'OFX';
  }
  if (isQifText(cleaned)) {
    return 'QIF';
  }
  if (cleaned.startsWith('<')) {
    return 'CAMT053';
  }
  if (/(?:^|\n):20:/.test(cleaned) && /(?:^|\n):60[FM]:/.test(cleaned)) {
    return 'MT940';
  }
  throw new Error('Unrecognized bank statement format (expected ISO 20022 CAMT.053 XML, SWIFT MT940, OFX/QFX, or QIF)');
}

function detectCamtSchemaVersion(documentRoot) {
  const attrs = documentRoot?.attrs || {};
  for (const val of Object.values(attrs)) {
    const m = /camt\.053\.001\.(\d{2})/i.exec(String(val));
    if (m) return `camt.053.001.${m[1]}`;
  }
  return 'camt.053.001.unknown';
}

function extractDate(parentNode, tagName) {
  const dtNode = findChild(parentNode, tagName);
  if (!dtNode) return '';
  const directDt = findPathText(dtNode, ['Dt']).trim();
  if (directDt) return directDt.slice(0, 10);
  const dtTm = findPathText(dtNode, ['DtTm']).trim();
  if (dtTm) return dtTm.slice(0, 10);
  return dtNode.text ? dtNode.text.trim().slice(0, 10) : '';
}

function extractEntryStatus(ntry) {
  const stsNode = findChild(ntry, 'Sts');
  if (!stsNode) return 'BOOK';
  const cd = findPathText(stsNode, ['Cd']).trim() || findPathText(stsNode, ['Prtry']).trim() || stsNode.text.trim();
  return (cd || 'BOOK').toUpperCase();
}

function extractCamtPartyName(partyNode) {
  if (!partyNode) return '';
  // camt.053.001.08 nests inside <Pty><Nm>, whereas camt.053.001.02 places <Nm> directly under <Dbtr>/<Cdtr>
  return (
    findPathText(partyNode, ['Pty', 'Nm']).trim() ||
    findPathText(partyNode, ['Nm']).trim() ||
    ''
  );
}

function extractCamtAccountId(acctNode) {
  if (!acctNode) return '';
  return (
    findPathText(acctNode, ['Id', 'IBAN']).replace(/\s+/g, '').toUpperCase() ||
    findPathText(acctNode, ['Id', 'Othr', 'Id']).trim() ||
    ''
  );
}

function extractBankTransactionCode(node) {
  const bkTxCd = findChild(node, 'BkTxCd');
  if (!bkTxCd) return '';
  const domn = findPathText(bkTxCd, ['Domn', 'Cd']).trim();
  const fmly = findPathText(bkTxCd, ['Domn', 'Fmly', 'Cd']).trim();
  const subFmly = findPathText(bkTxCd, ['Domn', 'Fmly', 'SubFmlyCd']).trim();
  const prtry = findPathText(bkTxCd, ['Prtry', 'Cd']).trim();
  const isoParts = [domn, fmly, subFmly].filter(Boolean).join('-');
  if (isoParts && prtry) return `${isoParts} (${prtry})`;
  return isoParts || prtry || '';
}

function parseCamtBalance(balNode, defaultCurrency) {
  const amtNode = findChild(balNode, 'Amt');
  const currency = (amtNode?.attrs?.Ccy || defaultCurrency || 'EUR').toUpperCase();
  const decimals = getCurrencyDecimals(currency);
  const absMinor = parseMinorUnits(amtNode?.text || '0', decimals);
  const cdtDbt = findPathText(balNode, ['CdtDbtInd']).trim().toUpperCase();
  const isDebit = cdtDbt === 'DBIT';
  const signedMinor = isDebit ? -absMinor : absMinor;
  const date = extractDate(balNode, 'Dt');
  return {
    currency,
    decimals,
    signedMinor,
    date,
    indicator: isDebit ? 'DBIT' : 'CRDT'
  };
}

function resolveEffectiveDirection(cdtDbtRaw, isReversal) {
  const baseDebit = String(cdtDbtRaw || '').trim().toUpperCase() === 'DBIT';
  if (isReversal) {
    return baseDebit ? 'CREDIT' : 'DEBIT';
  }
  return baseDebit ? 'DEBIT' : 'CREDIT';
}

export function parseCamt053(xmlInput, options = {}) {
  const root = parseSafeXml(xmlInput, options.xmlLimits);
  const schemaVersion = detectCamtSchemaVersion(root);
  const bkToCstmr = root.localName === 'BkToCstmrStmt' ? root : findChild(root, 'BkToCstmrStmt');
  if (!bkToCstmr) {
    throw new Error(`Expected ISO 20022 <BkToCstmrStmt> inside <${root.name}>`);
  }

  const messageId = findPathText(bkToCstmr, ['GrpHdr', 'MsgId']).trim();
  const creationDateTime = findPathText(bkToCstmr, ['GrpHdr', 'CreDtTm']).trim();
  const stmtNodes = findChildren(bkToCstmr, 'Stmt');
  if (stmtNodes.length === 0) {
    throw new Error('CAMT.053 document contains zero <Stmt> elements');
  }

  const sourceFile = options.fileName || '';
  const statements = stmtNodes.map((stmt, idx) => {
    const statementId = findPathText(stmt, ['Id']).trim() || `STMT-${idx + 1}`;
    const sequenceNumber =
      findPathText(stmt, ['ElctrncSeqNb']).trim() ||
      findPathText(stmt, ['LglSeqNb']).trim() ||
      String(idx + 1);
    const acctNode = findChild(stmt, 'Acct');
    const accountIban = extractCamtAccountId(acctNode);
    const accountOwnerName = extractCamtPartyName(findChild(acctNode, 'Ownr'));
    const declaredAcctCcy = findPathText(acctNode, ['Ccy']).trim().toUpperCase();
    const bankBic =
      findPathText(acctNode, ['Svcr', 'FinInstnId', 'BICFI']).trim() ||
      findPathText(acctNode, ['Svcr', 'FinInstnId', 'BIC']).trim();

    let opening = null;
    let closing = null;
    for (const bal of findChildren(stmt, 'Bal')) {
      const code =
        findPathText(bal, ['Tp', 'CdOrPrtry', 'Cd']).trim().toUpperCase() ||
        findPathText(bal, ['Tp', 'Cd']).trim().toUpperCase();
      if (code === 'OPBD' || (code === 'PRCD' && !opening)) {
        opening = parseCamtBalance(bal, declaredAcctCcy);
      } else if (code === 'CLBD') {
        closing = parseCamtBalance(bal, declaredAcctCcy);
      }
    }

    const currency = declaredAcctCcy || opening?.currency || closing?.currency || 'EUR';
    const decimals = getCurrencyDecimals(currency);
    const openingMinor = opening ? opening.signedMinor : 0n;
    let totalCreditsMinor = 0n;
    let totalDebitsMinor = 0n;
    let skippedPendingCount = 0;
    const warnings = [];
    const transactions = [];

    if (!opening || !closing) {
      warnings.push('Missing OPBD/PRCD or CLBD balance block in statement');
    }

    for (const ntry of findChildren(stmt, 'Ntry')) {
      const status = extractEntryStatus(ntry);
      if (status !== 'BOOK') {
        skippedPendingCount++;
        continue;
      }

      const amtNode = findChild(ntry, 'Amt');
      const entryCurrency = (amtNode?.attrs?.Ccy || currency).toUpperCase();
      const entryDecimals = getCurrencyDecimals(entryCurrency);
      const absEntryMinor = parseMinorUnits(amtNode?.text || '0', entryDecimals);
      const isReversal = findPathText(ntry, ['RvslInd']).trim().toLowerCase() === 'true';
      const ntryDir = resolveEffectiveDirection(findPathText(ntry, ['CdtDbtInd']), isReversal);

      if (entryCurrency === currency) {
        if (ntryDir === 'CREDIT') totalCreditsMinor += absEntryMinor;
        else totalDebitsMinor += absEntryMinor;
      } else {
        warnings.push(`Entry currency ${entryCurrency} differs from statement currency ${currency}`);
      }

      const bookingDate = extractDate(ntry, 'BookgDt');
      const valueDate = extractDate(ntry, 'ValDt') || bookingDate;
      const acctSvcrRef = findPathText(ntry, ['AcctSvcrRef']).trim();
      const addtlNtryInf = findPathText(ntry, ['AddtlNtryInf']).trim();
      const entryBkTxCd = extractBankTransactionCode(ntry);

      const txDtlsList = [];
      for (const dtl of findChildren(ntry, 'NtryDtls')) {
        for (const tx of findChildren(dtl, 'TxDtls')) {
          txDtlsList.push(tx);
        }
      }

      if (txDtlsList.length === 0) {
        const signedMinor = ntryDir === 'DEBIT' ? -absEntryMinor : absEntryMinor;
        transactions.push({
          sourceFile,
          statementId,
          format: schemaVersion,
          accountIban,
          sequence: transactions.length + 1,
          bookingDate,
          valueDate,
          direction: ntryDir,
          isReversal,
          amountMinor: absEntryMinor,
          signedAmountMinor: signedMinor,
          decimals: entryDecimals,
          amount: formatMinorUnits(absEntryMinor, entryDecimals),
          signedAmount: formatMinorUnits(signedMinor, entryDecimals),
          currency: entryCurrency,
          counterpartyName: '',
          counterpartyIban: '',
          counterpartyBic: '',
          endToEndId: '',
          uetr: '',
          mandateId: '',
          bankReference: acctSvcrRef,
          bankTxCode: entryBkTxCd,
          structuredReference: '',
          remittanceInfo: addtlNtryInf
        });
      } else {
        let batchSplitSum = 0n;
        for (const tx of txDtlsList) {
          const txAmtNode =
            findPathNode(tx, ['AmtDtls', 'TxAmt', 'Amt']) ||
            findPathNode(tx, ['AmtDtls', 'InstdAmt', 'Amt']) ||
            findChild(tx, 'Amt');
          const txCurrency = (txAmtNode?.attrs?.Ccy || entryCurrency).toUpperCase();
          const txDecimals = getCurrencyDecimals(txCurrency);
          const txAbsMinor = txAmtNode?.text
            ? parseMinorUnits(txAmtNode.text, txDecimals)
            : (txDtlsList.length === 1 ? absEntryMinor : 0n);
          const txDirRaw = findPathText(tx, ['CdtDbtInd']).trim();
          const txDir = txDirRaw ? resolveEffectiveDirection(txDirRaw, isReversal) : ntryDir;
          const signedMinor = txDir === 'DEBIT' ? -txAbsMinor : txAbsMinor;

          if (txCurrency === entryCurrency) {
            batchSplitSum += txDir === ntryDir ? txAbsMinor : -txAbsMinor;
          }

          const refsNode = findChild(tx, 'Refs');
          const rawE2E = findPathText(refsNode, ['EndToEndId']).trim();
          const endToEndId = rawE2E === 'NOTPROVIDED' ? '' : rawE2E;
          const uetr = findPathText(refsNode, ['UETR']).trim();
          const mandateId = findPathText(refsNode, ['MndtId']).trim();
          const txRef =
            findPathText(refsNode, ['AcctSvcrRef']).trim() ||
            findPathText(refsNode, ['TxId']).trim() ||
            findPathText(refsNode, ['InstrId']).trim() ||
            acctSvcrRef;

          const rltdParties = findChild(tx, 'RltdPties');
          const rltdAgts = findChild(tx, 'RltdAgts');
          const partyNode = txDir === 'CREDIT'
            ? (findChild(rltdParties, 'Dbtr') || findChild(rltdParties, 'UltmtDbtr'))
            : (findChild(rltdParties, 'Cdtr') || findChild(rltdParties, 'UltmtCdtr'));
          const acctTarget = txDir === 'CREDIT'
            ? findChild(rltdParties, 'DbtrAcct')
            : findChild(rltdParties, 'CdtrAcct');
          const agtTarget = txDir === 'CREDIT'
            ? findChild(rltdAgts, 'DbtrAgt')
            : findChild(rltdAgts, 'CdtrAgt');

          const counterpartyName = extractCamtPartyName(partyNode);
          const counterpartyIban = extractCamtAccountId(acctTarget);
          const counterpartyBic =
            findPathText(agtTarget, ['FinInstnId', 'BICFI']).trim() ||
            findPathText(agtTarget, ['FinInstnId', 'BIC']).trim();

          const rmtInf = findChild(tx, 'RmtInf');
          const ustrdParts = findChildren(rmtInf, 'Ustrd').map((n) => n.text.trim()).filter(Boolean);
          const strdNodes = findChildren(rmtInf, 'Strd');
          const strdRefs = strdNodes
            .map((s) => findPathText(s, ['CdtrRefInf', 'Ref']).trim())
            .filter(Boolean);
          const structuredReference = strdRefs.join('; ');
          const addtlTxInf = findPathText(tx, ['AddtlTxInf']).trim();
          const remittanceInfo = [
            ustrdParts.join(' '),
            structuredReference ? `REF:${structuredReference}` : '',
            addtlTxInf || addtlNtryInf
          ].filter(Boolean).join(' | ');

          transactions.push({
            sourceFile,
            statementId,
            format: schemaVersion,
            accountIban,
            sequence: transactions.length + 1,
            bookingDate,
            valueDate,
            direction: txDir,
            isReversal,
            amountMinor: txAbsMinor,
            signedAmountMinor: signedMinor,
            decimals: txDecimals,
            amount: formatMinorUnits(txAbsMinor, txDecimals),
            signedAmount: formatMinorUnits(signedMinor, txDecimals),
            currency: txCurrency,
            counterpartyName,
            counterpartyIban,
            counterpartyBic,
            endToEndId,
            uetr,
            mandateId,
            bankReference: txRef,
            bankTxCode: extractBankTransactionCode(tx) || entryBkTxCd,
            structuredReference,
            remittanceInfo
          });
        }

        if (txDtlsList.length > 1 && batchSplitSum !== absEntryMinor) {
          warnings.push(
            `Batch entry (${acctSvcrRef || 'N/A'}) split sum ${formatMinorUnits(batchSplitSum, entryDecimals)} differs from parent <Ntry> amount ${formatMinorUnits(absEntryMinor, entryDecimals)}`
          );
        }
      }
    }

    const recon = reconcileBalances(
      openingMinor,
      totalCreditsMinor,
      totalDebitsMinor,
      closing ? closing.signedMinor : null
    );
    if (!recon.reconciled) {
      warnings.push(
        `Control balance mismatch: Opening (${formatMinorUnits(openingMinor, decimals)}) + Credits (${formatMinorUnits(totalCreditsMinor, decimals)}) - Debits (${formatMinorUnits(totalDebitsMinor, decimals)}) = ${formatMinorUnits(recon.computedClosingMinor, decimals)}, declared Closing = ${formatMinorUnits(recon.declaredClosingMinor, decimals)}`
      );
    }

    const ibanCheck = /^[A-Z]{2}\d{2}/.test(accountIban) ? validateIbanChecksum(accountIban) : null;

    return {
      sourceFile,
      format: 'CAMT053',
      schemaVersion,
      messageId,
      creationDateTime,
      statementId,
      sequenceNumber,
      accountOwnerName,
      accountIban,
      accountIbanValid: ibanCheck ? ibanCheck.valid : null,
      bankBic,
      currency,
      decimals,
      openingDate: opening?.date || '',
      closingDate: closing?.date || '',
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
      reconciled: Boolean(opening && closing && recon.reconciled),
      skippedPendingCount,
      warnings,
      transactionCount: transactions.length,
      transactions
    };
  });

  return {
    format: 'CAMT053',
    schemaVersion,
    statementCount: statements.length,
    allReconciled: statements.every((s) => s.reconciled),
    statements
  };
}

function expandTwoDigitYearDate(yyMMdd) {
  if (!/^\d{6}$/.test(yyMMdd)) return '';
  const yy = Number.parseInt(yyMMdd.slice(0, 2), 10);
  const year = yy >= 70 ? 1900 + yy : 2000 + yy;
  return `${year}-${yyMMdd.slice(2, 4)}-${yyMMdd.slice(4, 6)}`;
}

function resolveMt940EntryDate(valueDateIso, mmdd) {
  if (!mmdd || !/^\d{4}$/.test(mmdd) || !valueDateIso) return valueDateIso;
  const valYear = Number.parseInt(valueDateIso.slice(0, 4), 10);
  const valMonth = Number.parseInt(valueDateIso.slice(5, 7), 10);
  const bookMonth = Number.parseInt(mmdd.slice(0, 2), 10);
  let bookYear = valYear;
  if (valMonth === 1 && bookMonth === 12) bookYear = valYear - 1;
  else if (valMonth === 12 && bookMonth === 1) bookYear = valYear + 1;
  return `${bookYear}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`;
}

function parseMt940BalanceTag(val) {
  const m = /^([CD])(\d{6})([A-Z]{3})([\d,.]+)$/.exec(val.trim());
  if (!m) {
    throw new Error(`Invalid MT940 balance field: "${val.slice(0, 40)}"`);
  }
  const currency = m[3].toUpperCase();
  const decimals = getCurrencyDecimals(currency);
  const absMinor = parseMinorUnits(m[4].replace(',', '.'), decimals);
  return {
    signedMinor: m[1] === 'D' ? -absMinor : absMinor,
    date: expandTwoDigitYearDate(m[2]),
    currency,
    decimals
  };
}

function parseMt940Field86(raw86) {
  const flat = String(raw86 || '').replace(/\r?\n/g, '').trim();
  const spaced = String(raw86 || '').replace(/\s+/g, ' ').trim();
  if (!spaced) {
    return {
      counterpartyName: '',
      counterpartyIban: '',
      counterpartyBic: '',
      endToEndId: '',
      mandateId: '',
      structuredReference: '',
      remittanceInfo: ''
    };
  }

  // German / Austrian GVC ?xx subfield encoding (e.g. 166?00SEPA CREDIT?20EREF+123?30BIC?31IBAN?32Name)
  if (/\?\d{2}/.test(flat)) {
    const subfields = new Map();
    const re = /\?(\d{2})([^?]*)/g;
    let m;
    while ((m = re.exec(flat)) !== null) {
      const code = m[1];
      const val = m[2].trim();
      subfields.set(code, subfields.has(code) ? `${subfields.get(code)}${val}` : val);
    }
    const purposeParts = [];
    for (let code = 20; code <= 29; code++) {
      const key = String(code).padStart(2, '0');
      if (subfields.get(key)) purposeParts.push(subfields.get(key));
    }
    for (let code = 60; code <= 63; code++) {
      const key = String(code);
      if (subfields.get(key)) purposeParts.push(subfields.get(key));
    }
    const joinedPurpose = purposeParts.join(' ').trim();
    const erefMatch = /(?:EREF\+)([^+\s]+)/i.exec(joinedPurpose);
    const mrefMatch = /(?:MREF\+)([^+\s]+)/i.exec(joinedPurpose);
    const credRefMatch = /(?:CRED\+|KREF\+)([^+\s]+)/i.exec(joinedPurpose);
    const svwzIdx = joinedPurpose.toUpperCase().indexOf('SVWZ+');
    const cleanPurpose = svwzIdx >= 0 ? joinedPurpose.slice(svwzIdx + 5).trim() : joinedPurpose;
    const name = [subfields.get('32') || '', subfields.get('33') || ''].join('').trim();
    const iban = (subfields.get('31') || '').replace(/\s+/g, '').toUpperCase();
    const bic = (subfields.get('30') || '').trim();

    return {
      counterpartyName: name,
      counterpartyIban: iban,
      counterpartyBic: bic,
      endToEndId: erefMatch ? erefMatch[1] : '',
      mandateId: mrefMatch ? mrefMatch[1] : '',
      structuredReference: credRefMatch ? credRefMatch[1] : '',
      remittanceInfo: cleanPurpose || subfields.get('00') || spaced
    };
  }

  // Standard SEPA tagged :86: (EREF+, MREF+, SVWZ+, CNAM+/NAME+, IBAN+, /EREF/, /REMI/, /NAME/)
  const erefMatch = /(?:EREF\+|\/EREF\/)([^+/\s]+)/i.exec(spaced);
  const mrefMatch = /(?:MREF\+|\/MREF\/)([^+/\s]+)/i.exec(spaced);
  const credMatch = /(?:KREF\+|\/MARF\/|\/CSID\/)([^+/\s]+)/i.exec(spaced);
  const nameMatch = /(?:CNAM\+|NAME\+|\/NAME\/)([^+/]+?)(?=\s+[A-Z]{4}\+|\/[A-Z]{4}\/|$)/i.exec(spaced);
  const svwzMatch = /(?:SVWZ\+|REMI\+|\/REMI\/)([^+/]+?)(?=\s+(?:CNAM|NAME|IBAN|BIC|ABWA)\+|\/[A-Z]{4}\/|$)/i.exec(spaced);
  const ibanMatch = /\b([A-Z]{2}\d{2}[A-Z0-9]{11,30})\b/.exec(spaced);

  return {
    counterpartyName: nameMatch ? nameMatch[1].trim() : '',
    counterpartyIban: ibanMatch ? ibanMatch[1] : '',
    counterpartyBic: '',
    endToEndId: erefMatch ? erefMatch[1] : '',
    mandateId: mrefMatch ? mrefMatch[1] : '',
    structuredReference: credMatch ? credMatch[1] : '',
    remittanceInfo: svwzMatch ? svwzMatch[1].trim() : spaced
  };
}

export function parseMt940(rawInput, options = {}) {
  const text = toTextInput(rawInput);
  const cleaned = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const tagRe = /^:(\d{2}[A-Z]?):(.*)$/gm;
  const tags = [];
  let match;
  while ((match = tagRe.exec(cleaned)) !== null) {
    tags.push({
      tag: match[1],
      value: match[2],
      start: match.index,
      afterHeader: tagRe.lastIndex
    });
  }
  if (tags.length === 0) {
    throw new Error('No SWIFT MT940 tags found');
  }

  for (let i = 0; i < tags.length; i++) {
    const end = i + 1 < tags.length ? tags[i + 1].start : cleaned.length;
    let extra = cleaned.slice(tags[i].afterHeader, end);
    extra = extra.replace(/\n-\}?\s*$/m, '').trim();
    tags[i].fullValue = extra ? `${tags[i].value}\n${extra}` : tags[i].value.trim();
  }

  const groups = [];
  let current = [];
  for (const item of tags) {
    if (item.tag === '20' && current.some((t) => t.tag.startsWith('62'))) {
      groups.push(current);
      current = [];
    }
    current.push(item);
  }
  if (current.length > 0) groups.push(current);

  const sourceFile = options.fileName || '';
  const statements = groups.map((grp, idx) => {
    let ref20 = '';
    let acct25 = '';
    let seq28 = '';
    let opening = null;
    let closing = null;
    const rawEntries = [];

    for (const t of grp) {
      if (t.tag === '20') ref20 = t.fullValue.split('\n')[0].trim();
      else if (t.tag === '25') acct25 = t.fullValue.split('\n')[0].trim();
      else if (t.tag === '28C' || t.tag === '28') seq28 = t.fullValue.split('\n')[0].trim();
      else if (t.tag === '60F' || (t.tag === '60M' && !opening)) opening = parseMt940BalanceTag(t.fullValue.split('\n')[0]);
      else if (t.tag === '62F' || t.tag === '62M') closing = parseMt940BalanceTag(t.fullValue.split('\n')[0]);
      else if (t.tag === '61') {
        const lines61 = t.fullValue.split('\n');
        rawEntries.push({
          line61: lines61[0].trim(),
          extra61: lines61.slice(1).join(' ').trim(),
          info86: ''
        });
      } else if (t.tag === '86' && rawEntries.length > 0) {
        const prev = rawEntries[rawEntries.length - 1];
        prev.info86 = prev.info86 ? `${prev.info86}\n${t.fullValue}` : t.fullValue;
      }
    }

    const currency = opening?.currency || closing?.currency || 'EUR';
    const decimals = getCurrencyDecimals(currency);
    const openingMinor = opening ? opening.signedMinor : 0n;
    let totalCreditsMinor = 0n;
    let totalDebitsMinor = 0n;
    const warnings = [];

    if (!opening || !closing) {
      warnings.push('Missing :60F/M: opening or :62F/M: closing balance tag');
    }

    const acctClean = acct25.replace(/[\s/]+/g, '').toUpperCase();
    const ibanMatch25 = /([A-Z]{2}\d{2}[A-Z0-9]{10,30})/.exec(acctClean);
    const accountIban = ibanMatch25 ? ibanMatch25[1] : acct25;
    const statementId = ref20 || `MT940-${idx + 1}`;

    const transactions = rawEntries.map((entry, txIdx) => {
      const m61 = /^(\d{6})(\d{4})?(R?[CD])([A-Z])?([\d,.]+)([A-Z0-9]{4})([^/\n]*)(?:\/\/(.*))?$/.exec(entry.line61);
      if (!m61) {
        throw new Error(`Malformed MT940 :61: transaction line: "${entry.line61.slice(0, 60)}"`);
      }
      const valueDate = expandTwoDigitYearDate(m61[1]);
      const bookingDate = resolveMt940EntryDate(valueDate, m61[2]);
      const dcMark = m61[3];
      const isReversal = dcMark.startsWith('R');
      // D = Debit, RC = Reversal of Credit (reduces balance -> Debit), C = Credit, RD = Reversal of Debit (increases balance -> Credit)
      const isDebit = dcMark === 'D' || dcMark === 'RC';
      const absMinor = parseMinorUnits(m61[5].replace(',', '.'), decimals);
      if (isDebit) totalDebitsMinor += absMinor;
      else totalCreditsMinor += absMinor;

      const signedMinor = isDebit ? -absMinor : absMinor;
      const txTypeCode = m61[6] || '';
      const customerRef = (m61[7] || '').trim();
      const bankRef = (m61[8] || '').trim();
      const parsed86 = parseMt940Field86(entry.info86);
      const fallbackRemittance = [parsed86.remittanceInfo, entry.extra61].filter(Boolean).join(' | ');

      return {
        sourceFile,
        statementId,
        format: 'MT940',
        accountIban,
        sequence: txIdx + 1,
        bookingDate,
        valueDate,
        direction: isDebit ? 'DEBIT' : 'CREDIT',
        isReversal,
        amountMinor: absMinor,
        signedAmountMinor: signedMinor,
        decimals,
        amount: formatMinorUnits(absMinor, decimals),
        signedAmount: formatMinorUnits(signedMinor, decimals),
        currency,
        counterpartyName: parsed86.counterpartyName,
        counterpartyIban: parsed86.counterpartyIban,
        counterpartyBic: parsed86.counterpartyBic,
        endToEndId: parsed86.endToEndId || (customerRef && customerRef !== 'NONREF' ? customerRef : ''),
        uetr: '',
        mandateId: parsed86.mandateId,
        bankReference: bankRef,
        bankTxCode: txTypeCode,
        structuredReference: parsed86.structuredReference,
        remittanceInfo: fallbackRemittance
      };
    });

    const recon = reconcileBalances(
      openingMinor,
      totalCreditsMinor,
      totalDebitsMinor,
      closing ? closing.signedMinor : null
    );
    if (!recon.reconciled) {
      warnings.push(
        `Control balance mismatch: Opening (${formatMinorUnits(openingMinor, decimals)}) + Credits (${formatMinorUnits(totalCreditsMinor, decimals)}) - Debits (${formatMinorUnits(totalDebitsMinor, decimals)}) = ${formatMinorUnits(recon.computedClosingMinor, decimals)}, declared Closing = ${formatMinorUnits(recon.declaredClosingMinor, decimals)}`
      );
    }

    const ibanCheck = /^[A-Z]{2}\d{2}/.test(accountIban) ? validateIbanChecksum(accountIban) : null;

    return {
      sourceFile,
      format: 'MT940',
      schemaVersion: 'SWIFT-MT940',
      messageId: ref20,
      creationDateTime: '',
      statementId,
      sequenceNumber: seq28 || String(idx + 1),
      accountOwnerName: '',
      accountIban,
      accountIbanValid: ibanCheck ? ibanCheck.valid : null,
      bankBic: '',
      currency,
      decimals,
      openingDate: opening?.date || '',
      closingDate: closing?.date || '',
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
      reconciled: Boolean(opening && closing && recon.reconciled),
      skippedPendingCount: 0,
      warnings,
      transactionCount: transactions.length,
      transactions
    };
  });

  return {
    format: 'MT940',
    schemaVersion: 'SWIFT-MT940',
    statementCount: statements.length,
    allReconciled: statements.every((s) => s.reconciled),
    statements
  };
}

export function parseBankStatement(rawInput, options = {}) {
  const fmt = options.format && options.format !== 'AUTO'
    ? String(options.format).toUpperCase()
    : detectStatementFormat(rawInput, options.fileName);
  if (fmt === 'CAMT053') return parseCamt053(rawInput, options);
  if (fmt === 'MT940') return parseMt940(rawInput, options);
  if (fmt === 'OFX' || fmt === 'QFX') return parseOfx(rawInput, { ...options, format: fmt });
  if (fmt === 'QIF') return parseQif(rawInput, options);
  throw new Error(`Unsupported bank statement format: ${fmt}`);
}
