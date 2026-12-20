/**
 * 100% Client-Side Browser Controller for auto-einvoice.
 * Supports both Bank/Card Statements (CAMT.053, MT940, OFX, QFX, QIF) and EU E-Invoices
 * (XRechnung, Peppol UBL 2.1, UN/CEFACT CII, KSeF, ZUGFeRD PDF/A-3).
 * Renders all parsed fields strictly via textContent (zero innerHTML XSS vectors).
 */

import {
  SAMPLE_STATEMENTS,
  COLUMN_TEMPLATES,
  DEFAULT_LICENSE_CONFIG,
  buildStatementWorkbookBytes,
  parseCamt053,
  verifyProLicenseKey
} from '../core/index.mjs';

const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const STORAGE_PRO_KEY = DEFAULT_LICENSE_CONFIG.storageKey;
const STORAGE_TEMPLATE_KEY = 'auto_einvoice_template_v1';
const STORAGE_CUSTOM_COLS_KEY = 'auto_einvoice_custom_cols_v1';

export const I18N = Object.freeze({
  en: {
    dropPrompt: 'Drop CAMT.053 / MT940 / OFX / QIF Statements, XRechnung / Peppol / ZUGFeRD E-Invoices (.xml, .pdf, .sta, .ofx, .qfx, .qif), or PRO Batch (.zip)',
    selectBtn: 'Select Statement or E-Invoice File(s)',
    trySample: 'Or test instantly in-browser:',
    templateLabel: 'Export Preset:',
    downloadXlsx: 'Download Excel (.xlsx)',
    downloadCsv: 'Download CSV (.csv)',
    downloadPdf: 'Download A4 PDF (.pdf)',
    proBtn: 'Batch PRO License',
    proActiveBadge: 'PRO UNLOCKED',
    proDrawerTitle: 'Unlock Batch PRO (Lifetime Key - EUR 24 one-time)',
    proDrawerDesc: 'Convert up to 250 CAMT.053 / MT940 statements or XRechnung / Peppol / ZUGFeRD / KSeF e-invoices (including multi-month .zip archives) into one reconciled Excel (.xlsx) workbook + unlock DATEV EXTF v700, Lexoffice, Rivile, and custom column presets. Verified 100% offline via WebCrypto signature.',
    proBuyCta: 'Get Lifetime PRO Key (EUR 24)',
    proVerifyBtn: 'Verify License',
    proUpsellText: 'Need multi-file batch (.zip up to 250 files) or DATEV EXTF / Lexoffice / Rivile presets? Unlock Lifetime PRO for EUR 24 one-time.',
    proHaveKeyBtn: 'Enter License Key',
    proRequiredBatch: 'Batch conversion of multiple files requires Lifetime PRO (EUR 24 one-time, up to 250 files per run). Free tier converts 1 file at a time.',
    proRequiredZip: 'ZIP archive batch extraction requires a Lifetime PRO license key (EUR 24 one-time).',
    proRequiredTemplate: 'Selected accounting preset (DATEV / Lexoffice / Rivile / Custom) requires a Lifetime PRO license key (EUR 24 one-time).',
    reconciledOk: 'Verification OK: All statement control balances & EN 16931 e-invoice totals match!',
    reconciledWarn: 'WARNING: Balance mismatch or EN 16931 validation issue detected! Check summary tables below.',
    processing: 'Converting locally in Web Worker (zero network upload)...'
  },
  de: {
    dropPrompt: 'CAMT.053 / MT940 / OFX / QIF Kontoauszug, XRechnung / Peppol / ZUGFeRD E-Rechnung (.xml, .pdf, .sta, .ofx, .qfx, .qif) oder PRO-Stapel (.zip) ablegen',
    selectBtn: 'Kontoauszug / E-Rechnung waehlen',
    trySample: 'Sofort lokal testen:',
    templateLabel: 'Export-Vorlage:',
    downloadXlsx: 'Excel herunterladen (.xlsx)',
    downloadCsv: 'CSV / DATEV herunterladen (.csv)',
    downloadPdf: 'A4-PDF herunterladen (.pdf)',
    proBtn: 'PRO-Lizenz (Stapel/DATEV)',
    proActiveBadge: 'PRO AKTIV',
    proDrawerTitle: 'Batch PRO freischalten (Lebenslanger Schluessel - EUR 24 einmalig)',
    proDrawerDesc: 'Konvertieren Sie bis zu 250 CAMT.053 / MT940 Kontoauszuege oder XRechnung / ZUGFeRD / Peppol E-Rechnungen (inkl. .zip-Archiven) in eine abgestimmte Excel-Mappe (.xlsx) und schalten Sie DATEV Buchungsstapel EXTF v700 (SKR03), DATEV Bank und Lexoffice frei. 100% lokale Offline-Pruefung.',
    proBuyCta: 'Lebenslangen PRO-Key holen (EUR 24)',
    proVerifyBtn: 'Lizenz pruefen',
    proUpsellText: 'Mehrere Dateien (.zip bis 250 Belege) oder DATEV EXTF v700 / Lexoffice Export benoetigt? Lebenslange PRO-Lizenz fuer einmalig EUR 24.',
    proHaveKeyBtn: 'Lizenzschluessel eingeben',
    proRequiredBatch: 'Stapelverarbeitung mehrerer Dateien erfordert Batch PRO (EUR 24 einmalig, bis 250 Dateien). Gratis-Modus verarbeitet 1 Datei pro Durchlauf.',
    proRequiredZip: 'Direkter .zip-Archiv-Import erfordert einen lebenslangen PRO-Lizenzschluessel (EUR 24 einmalig).',
    proRequiredTemplate: 'Die gewaehlte Buchhaltungs-Vorlage (DATEV / Lexoffice / Benutzerdefiniert) erfordert Batch PRO (EUR 24 einmalig).',
    reconciledOk: 'Pruefung OK: Alle Kontoauszug-Salden und EN 16931 E-Rechnungssummen stimmen exakt!',
    reconciledWarn: 'WARNUNG: Saldendifferenz oder EN 16931 Prueffehler erkannt! Bitte Tabellen unten pruefen.',
    processing: 'Lokale Verarbeitung im Web Worker (kein Server-Upload)...'
  },
  lt: {
    dropPrompt: 'Ikelti CAMT.053 / MT940 / OFX / QIF israsa, Peppol / UBL / XRechnung el. saskaita (.xml, .pdf, .sta, .ofx, .qfx, .qif) arba PRO archyva (.zip)',
    selectBtn: 'Pasirinkti israsa arba el. saskaita',
    trySample: 'Arba isbandyti narsykleje:',
    templateLabel: 'Eksporto sablonas:',
    downloadXlsx: 'Atsisiusti Excel (.xlsx)',
    downloadCsv: 'Atsisiusti CSV (.csv)',
    downloadPdf: 'Atsisiusti A4 PDF (.pdf)',
    proBtn: 'PRO licencija (ZIP / Rivile)',
    proActiveBadge: 'PRO AKTYVUOTA',
    proDrawerTitle: 'Atrakinti Batch PRO (neterminuotas raktas - EUR 24 vienkartinis)',
    proDrawerDesc: 'Sujunkite iki 250 CAMT.053 / MT940 banko israsu ar Peppol / XRechnung el. saskaitu (iskaitant keliu menesiu .zip archyvus) i viena suderinta Excel (.xlsx) darbaknyge ir atrakinkite Rivile / Finvalda, DATEV bei pasirinktinius stulpelius. 100% vietine offline patikra.',
    proBuyCta: 'Isigyti PRO rakta (EUR 24)',
    proVerifyBtn: 'Patikrinti rakta',
    proUpsellText: 'Reikia sujungti kelis israsus (.zip iki 250 failu) arba eksportuoti i Rivile / Finvalda? Atrakinkite neterminuota PRO uz EUR 24.',
    proHaveKeyBtn: 'Ivesti PRO rakta',
    proRequiredBatch: 'Keliu failu paketiniam konvertavimui reikalinga PRO licencija (EUR 24 vienkartinis mokestis, iki 250 failu). Nemokamai apdorojamas 1 failas.',
    proRequiredZip: 'ZIP archyvu isskleidimui ir sujungimui reikalinga neterminuota PRO licencija (EUR 24).',
    proRequiredTemplate: 'Pasirinktas buhalterinis sablonas (Rivile / Finvalda / DATEV / Custom) prieinamas su PRO licencija (EUR 24).',
    reconciledOk: 'Patikra sekminga: kontrolinis balansas ir EN 16931 el. saskaitu sumos tiksliai sutampa!',
    reconciledWarn: 'ISPEJIMAS: rastas balanso arba EN 16931 sumu neatitikimas! Patikrinkite suvestine zemiau.',
    processing: 'Apdorojama lokaliai Web Worker gijoje (jokio siuntimo i serveri)...'
  },
  pl: {
    dropPrompt: 'Upusc wyciag CAMT.053 / MT940 / OFX / QIF, fakture KSeF / Peppol / XRechnung (.xml, .pdf, .sta, .ofx, .qfx, .qif) lub paczke PRO (.zip)',
    selectBtn: 'Wybierz wyciag lub e-fakture XML/PDF',
    trySample: 'Lub przetestuj od razu w przegladarce:',
    templateLabel: 'Szablon eksportu:',
    downloadXlsx: 'Pobierz Excel (.xlsx)',
    downloadCsv: 'Pobierz CSV (.csv)',
    downloadPdf: 'Pobierz A4 PDF (.pdf)',
    proBtn: 'Licencja PRO (ZIP / Wsadowo)',
    proActiveBadge: 'PRO AKTYWNE',
    proDrawerTitle: 'Odblokuj Batch PRO (Klucz bezterminowy - EUR 24 jednorazowo)',
    proDrawerDesc: 'Przetwarzaj wsadowo do 250 wyciagow CAMT.053 / MT940 lub faktur KSeF FA(2)/FA(3) i Peppol (w tym archiwa .zip) do jednego uzgodnionego rejestru Excel (.xlsx) oraz odblokuj szablony ksiegowe i wlasny uklad kolumn. 100% lokalna weryfikacja offline.',
    proBuyCta: 'Kup bezterminowy klucz PRO (EUR 24)',
    proVerifyBtn: 'Zweryfikuj klucz',
    proUpsellText: 'Masz paczke wielu faktur KSeF lub wyciagow (.zip do 250 plikow)? Odblokuj bezterminowa licencje PRO za EUR 24 jednorazowo.',
    proHaveKeyBtn: 'Wpisz klucz PRO',
    proRequiredBatch: 'Przetwarzanie wsadowe wielu plikow wymaga licencji PRO (EUR 24 jednorazowo, do 250 plikow). Wersja darmowa przetwarza 1 plik naraz.',
    proRequiredZip: 'Import archiwow .zip wymaga bezterminowego klucza licencyjnego PRO (EUR 24 jednorazowo).',
    proRequiredTemplate: 'Wybrany szablon ksiegowy wymaga klucza licencyjnego Batch PRO (EUR 24 jednorazowo).',
    reconciledOk: 'Weryfikacja OK: Salda wyciagu oraz sumy faktur KSeF / EN 16931 sa w pelni zgodne!',
    reconciledWarn: 'UWAGA: Wykryto niezgodnosc salda lub blad sum EN 16931! Sprawdz tabele ponizej.',
    processing: 'Przetwarzanie 100% lokalnie w Web Worker (zero wysylania na serwer)...'
  },
  fr: {
    dropPrompt: 'Glissez vos releves CAMT.053 / MT940 / OFX / QIF, factures Factur-X / Peppol (.xml, .pdf, .sta, .ofx, .qfx, .qif) ou archive PRO (.zip)',
    selectBtn: 'Choisir un releve ou une e-facture',
    trySample: 'Ou tester instantanement dans le navigateur:',
    templateLabel: 'Modele export:',
    downloadXlsx: 'Telecharger Excel (.xlsx)',
    downloadCsv: 'Telecharger CSV (.csv)',
    downloadPdf: 'Telecharger PDF A4 (.pdf)',
    proBtn: 'Licence PRO (Lot ZIP)',
    proActiveBadge: 'PRO ACTIF',
    proDrawerTitle: 'Debloquer Batch PRO (Cle a vie - EUR 24 paiement unique)',
    proDrawerDesc: 'Convertissez par lot jusqu a 250 releves CAMT.053 / MT940 ou factures Factur-X / Peppol UBL (archives .zip incluses) en un seul classeur Excel (.xlsx) rapproche et debloquez les modeles comptables personnalises. Verification 100% hors-ligne.',
    proBuyCta: 'Obtenir la cle PRO a vie (EUR 24)',
    proVerifyBtn: 'Verifier la cle',
    proUpsellText: 'Besoin de convertir un lot .zip (jusqu a 250 fichiers) ou des colonnes personnalisees? Licence PRO a vie pour EUR 24.',
    proHaveKeyBtn: 'Saisir une cle PRO',
    proRequiredBatch: 'Le traitement par lot de plusieurs fichiers necessite Batch PRO (EUR 24 unique, jusqu a 250 fichiers). Le mode gratuit traite 1 fichier.',
    proRequiredZip: 'L extraction directe d archives .zip necessite une cle PRO a vie (EUR 24 paiement unique).',
    proRequiredTemplate: 'Le modele comptable selectionne necessite une cle Batch PRO (EUR 24 paiement unique).',
    reconciledOk: 'Verification OK: Les soldes bancaires et totaux Factur-X / EN 16931 correspondent exactement!',
    reconciledWarn: 'ATTENTION: Ecart de solde ou erreur EN 16931 detecte! Verifiez le tableau ci-dessous.',
    processing: 'Traitement 100% local dans le Web Worker (aucun envoi serveur)...'
  }
});

function safeGetStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Ignore private-mode storage quota errors
  }
}

function clearNode(el) {
  if (!el) return;
  while (el.firstChild) el.removeChild(el.firstChild);
}

function createCell(tag, text, className = '') {
  const cell = document.createElement(tag);
  cell.textContent = text === null || text === undefined ? '' : String(text);
  if (className) cell.className = className;
  return cell;
}

function triggerBlobDownload(bytesOrText, mimeType, fileName) {
  const blob = new Blob([bytesOrText], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function initApp() {
  const docLang = (document.documentElement.lang || navigator.language || 'en').slice(0, 2).toLowerCase();
  let currentLang = I18N[docLang] ? docLang : 'en';
  let isPro = Boolean(safeGetStorage(STORAGE_PRO_KEY));
  let lastInputs = null;
  let lastResult = null;
  let workerReqSeq = 1;

  const workerUrl = new URL('../worker/statement-worker.mjs', import.meta.url);
  const worker = new Worker(workerUrl, { type: 'module' });
  const pendingRequests = new Map();

  worker.addEventListener('message', (event) => {
    const { requestId, ok, result, error } = event.data || {};
    const resolver = pendingRequests.get(requestId);
    if (!resolver) return;
    pendingRequests.delete(requestId);
    if (ok) resolver.resolve(result);
    else resolver.reject(Object.assign(new Error(error?.message || 'Worker error'), { code: error?.code }));
  });

  function runWorkerBatch(payload) {
    const requestId = workerReqSeq++;
    return new Promise((resolve, reject) => {
      pendingRequests.set(requestId, { resolve, reject });
      worker.postMessage({ requestId, action: 'CONVERT_BATCH', payload });
    });
  }

  const langSelect = document.getElementById('lang-select');
  const proPill = document.getElementById('pro-pill');
  const proToggleBtn = document.getElementById('btn-pro-toggle');
  const proDrawer = document.getElementById('pro-drawer');
  const proDrawerTitle = document.getElementById('pro-drawer-title');
  const proDrawerDesc = document.getElementById('pro-drawer-desc');
  const proCheckoutLink = document.getElementById('pro-checkout-link');
  const proVerifyBtn = document.getElementById('pro-verify-btn');
  const proForm = document.getElementById('pro-form');
  const proKeyInput = document.getElementById('pro-key-input');
  const proStatusText = document.getElementById('pro-status-text');
  const proUpsellStrip = document.getElementById('pro-upsell-strip');
  const proUpsellText = document.getElementById('pro-upsell-text');
  const proUpsellBuy = document.getElementById('pro-upsell-buy');
  const proUpsellHaveKey = document.getElementById('pro-upsell-have-key');
  const dropzone = document.getElementById('dropzone');
  const dropPromptEl = document.getElementById('drop-prompt');
  const fileInput = document.getElementById('file-input');
  const btnSelectFiles = document.getElementById('btn-select-files');
  const trySampleLabel = document.getElementById('try-sample-label');
  const templateLabelEl = document.getElementById('template-label');
  const templateSelect = document.getElementById('template-select');
  const customColsPanel = document.getElementById('custom-cols-panel');
  const colCheckboxesWrap = document.getElementById('col-checkboxes');
  const btnDownloadXlsx = document.getElementById('btn-download-xlsx');
  const btnDownloadCsv = document.getElementById('btn-download-csv');
  const btnDownloadPdf = document.getElementById('btn-download-pdf');
  const statusBanner = document.getElementById('status-banner');
  const resultsSection = document.getElementById('results-section');
  const summaryCards = document.getElementById('summary-cards');
  const statementResultsBlock = document.getElementById('statement-results-block');
  const invoiceResultsBlock = document.getElementById('invoice-results-block');
  const summaryTbody = document.getElementById('summary-tbody');
  const txTbody = document.getElementById('tx-tbody');
  const invRegisterTbody = document.getElementById('inv-register-tbody');
  const invLinesTbody = document.getElementById('inv-lines-tbody');

  const savedColsRaw = safeGetStorage(STORAGE_CUSTOM_COLS_KEY);
  const savedCols = savedColsRaw ? JSON.parse(savedColsRaw) : COLUMN_TEMPLATES.STANDARD.columns.map((c) => c.key);
  for (const col of COLUMN_TEMPLATES.STANDARD.columns) {
    const lbl = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = col.key;
    cb.checked = savedCols.includes(col.key);
    cb.addEventListener('change', () => {
      const selected = getSelectedCustomColumns();
      safeSetStorage(STORAGE_CUSTOM_COLS_KEY, JSON.stringify(selected));
      if (lastInputs) convertInputs(lastInputs);
    });
    lbl.appendChild(cb);
    lbl.appendChild(document.createTextNode(` ${col.header}`));
    colCheckboxesWrap.appendChild(lbl);
  }

  function getSelectedCustomColumns() {
    const checked = Array.from(colCheckboxesWrap.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value);
    return checked.length > 0 ? checked : COLUMN_TEMPLATES.STANDARD.columns.map((c) => c.key);
  }

  function setStatus(message, kind = 'ok') {
    if (!message) {
      statusBanner.className = 'status-banner';
      statusBanner.textContent = '';
      return;
    }
    statusBanner.className = `status-banner visible ${kind}`;
    statusBanner.textContent = message;
  }

  function syncLanguageUi() {
    const t = I18N[currentLang] || I18N.en;
    langSelect.value = currentLang;
    dropPromptEl.textContent = t.dropPrompt;
    btnSelectFiles.textContent = t.selectBtn;
    trySampleLabel.textContent = t.trySample;
    templateLabelEl.textContent = t.templateLabel;
    btnDownloadXlsx.textContent = t.downloadXlsx;
    btnDownloadCsv.textContent = t.downloadCsv;
    if (btnDownloadPdf) btnDownloadPdf.textContent = t.downloadPdf;
    proToggleBtn.textContent = t.proBtn;
    proPill.textContent = t.proActiveBadge;
    proPill.classList.toggle('visible', isPro);
    if (proDrawerTitle) proDrawerTitle.textContent = t.proDrawerTitle;
    if (proDrawerDesc) proDrawerDesc.textContent = t.proDrawerDesc;
    if (proCheckoutLink) proCheckoutLink.textContent = t.proBuyCta;
    if (proVerifyBtn) proVerifyBtn.textContent = t.proVerifyBtn;
    if (proUpsellText) proUpsellText.textContent = t.proUpsellText;
    if (proUpsellBuy) proUpsellBuy.textContent = t.proBuyCta;
    if (proUpsellHaveKey) proUpsellHaveKey.textContent = t.proHaveKeyBtn;
    if (proUpsellStrip) {
      proUpsellStrip.classList.toggle('is-hidden', isPro || !lastResult);
    }
  }

  function openProDrawerAndFocus() {
    proDrawer.classList.add('visible');
    if (typeof proDrawer.scrollIntoView === 'function') {
      proDrawer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    if (proKeyInput && typeof proKeyInput.focus === 'function') {
      proKeyInput.focus({ preventScroll: true });
    }
  }

  const savedTemplate = safeGetStorage(STORAGE_TEMPLATE_KEY);
  if (savedTemplate && (COLUMN_TEMPLATES[savedTemplate] || savedTemplate === 'CUSTOM')) {
    templateSelect.value = savedTemplate;
  }

  function syncCustomPanelVisibility() {
    customColsPanel.classList.toggle('visible', templateSelect.value === 'CUSTOM');
  }

  function renderResults(res) {
    const t = I18N[currentLang] || I18N.en;
    lastResult = res;
    btnDownloadXlsx.disabled = false;
    btnDownloadCsv.disabled = false;
    if (btnDownloadPdf) {
      const hasPdf = Boolean(res.pdfBytes && res.pdfBytes.byteLength > 0);
      btnDownloadPdf.disabled = !hasPdf;
      btnDownloadPdf.classList.toggle('is-hidden', !hasPdf);
    }
    resultsSection.classList.add('visible');
    if (proUpsellStrip) {
      proUpsellStrip.classList.toggle('is-hidden', isPro);
    }

    setStatus(res.allReconciled ? t.reconciledOk : t.reconciledWarn, res.allReconciled ? 'ok' : 'error');

    clearNode(summaryCards);
    const metrics = [];
    if (res.statementCount > 0) {
      const firstStmt = res.statements[0] || {};
      metrics.push(
        { label: 'Statements / Files', val: `${res.statementCount} / ${res.fileCount}` },
        { label: 'Booked Transactions', val: String(res.transactionCount) },
        { label: 'Opening -> Closing', val: `${firstStmt.openingBalance || '0.00'} -> ${firstStmt.closingBalance || '0.00'} ${firstStmt.currency || ''}` },
        { label: 'Control Balance', val: res.allStatementsReconciled ? 'PASS (0.00 diff)' : 'MISMATCH' }
      );
    }
    if (res.invoiceCount > 0) {
      const firstInv = res.invoices[0] || {};
      metrics.push(
        { label: 'E-Invoices Processed', val: `${res.invoiceCount} (${res.invoiceLineCount} lines)` },
        { label: 'Invoice Standard', val: firstInv.syntax || 'EN 16931' },
        { label: 'Payable Total (1st)', val: `${firstInv.totals?.payableAmount || '0.00'} ${firstInv.currency || 'EUR'}` },
        { label: 'EN 16931 Math Check', val: res.allInvoicesValid ? 'PASS (EN 16931 OK)' : 'VALIDATION ERROR' }
      );
    }

    for (const m of metrics) {
      const box = document.createElement('div');
      box.className = 'metric-box';
      box.appendChild(createCell('div', m.label, 'metric-label'));
      box.appendChild(createCell('div', m.val, 'metric-value'));
      summaryCards.appendChild(box);
    }

    if (statementResultsBlock) {
      statementResultsBlock.classList.toggle('is-hidden', !(res.statementCount > 0));
    }
    clearNode(summaryTbody);
    for (const s of res.statements || []) {
      const tr = document.createElement('tr');
      tr.appendChild(createCell('td', s.statementId));
      tr.appendChild(createCell('td', s.schemaVersion));
      tr.appendChild(createCell('td', s.accountIban));
      tr.appendChild(createCell('td', `${s.openingBalance} ${s.currency}`, 'num'));
      tr.appendChild(createCell('td', `+${s.totalCredits}`, 'num'));
      tr.appendChild(createCell('td', `-${s.totalDebits}`, 'num'));
      tr.appendChild(createCell('td', `${s.closingBalance} ${s.currency}`, 'num'));
      tr.appendChild(createCell('td', s.reconciled ? 'PASS' : `DIFF ${s.balanceDifference}`));
      summaryTbody.appendChild(tr);
    }

    clearNode(txTbody);
    for (const tx of res.previewTransactions || []) {
      const tr = document.createElement('tr');
      tr.appendChild(createCell('td', tx.bookingDate));
      tr.appendChild(createCell('td', tx.direction));
      tr.appendChild(createCell('td', `${tx.signedAmount} ${tx.currency}`, 'num'));
      tr.appendChild(createCell('td', tx.counterpartyName));
      tr.appendChild(createCell('td', tx.counterpartyIban));
      tr.appendChild(createCell('td', tx.endToEndId || tx.structuredReference));
      tr.appendChild(createCell('td', tx.remittanceInfo, 'wrap'));
      txTbody.appendChild(tr);
    }

    if (invoiceResultsBlock) {
      invoiceResultsBlock.classList.toggle('is-hidden', !(res.invoiceCount > 0));
    }
    if (invRegisterTbody) {
      clearNode(invRegisterTbody);
      for (const inv of res.invoiceRegisterRows || []) {
        const tr = document.createElement('tr');
        tr.appendChild(createCell('td', inv.invoiceNumber));
        tr.appendChild(createCell('td', inv.syntax));
        tr.appendChild(createCell('td', inv.issueDate));
        tr.appendChild(createCell('td', `${inv.sellerName} (${inv.sellerVatId || '-'})`));
        tr.appendChild(createCell('td', `${inv.buyerName} (${inv.buyerVatId || '-'})`));
        tr.appendChild(createCell('td', `${inv.taxExclusiveAmount} ${inv.currency}`, 'num'));
        tr.appendChild(createCell('td', `${inv.taxAmount} ${inv.currency}`, 'num'));
        tr.appendChild(createCell('td', `${inv.payableAmount} ${inv.currency}`, 'num'));
        tr.appendChild(createCell('td', inv.en16931Status));
        invRegisterTbody.appendChild(tr);
      }
    }
    if (invLinesTbody) {
      clearNode(invLinesTbody);
      for (const ln of res.previewInvoiceLines || []) {
        const tr = document.createElement('tr');
        tr.appendChild(createCell('td', ln.invoiceNumber));
        tr.appendChild(createCell('td', ln.lineId));
        tr.appendChild(createCell('td', ln.itemName, 'wrap'));
        tr.appendChild(createCell('td', `${ln.quantity} ${ln.unitCode}`, 'num'));
        tr.appendChild(createCell('td', ln.unitPrice, 'num'));
        tr.appendChild(createCell('td', `${ln.vatRate}%`, 'num'));
        tr.appendChild(createCell('td', `${ln.lineNetAmount} ${ln.currency}`, 'num'));
        invLinesTbody.appendChild(tr);
      }
    }
  }

  async function convertInputs(inputs) {
    const t = I18N[currentLang] || I18N.en;
    lastInputs = inputs;
    setStatus(t.processing, 'ok');
    try {
      const res = await runWorkerBatch({
        files: inputs,
        isPro,
        templateId: templateSelect.value,
        customColumns: templateSelect.value === 'CUSTOM' ? getSelectedCustomColumns() : null
      });
      renderResults(res);
    } catch (err) {
      const code = String(err?.code || '');
      if (code.startsWith('PRO_REQUIRED')) {
        openProDrawerAndFocus();
        const localizedMsg =
          code === 'PRO_REQUIRED_BATCH'
            ? t.proRequiredBatch
            : code === 'PRO_REQUIRED_ZIP'
              ? t.proRequiredZip
              : t.proRequiredTemplate;
        setStatus(localizedMsg || err?.message || 'PRO license required', 'error');
        return;
      }
      setStatus(err?.message || 'Conversion failed', 'error');
    }
  }

  async function handleBrowserFileList(fileList) {
    const arr = Array.from(fileList || []);
    if (arr.length === 0) return;
    const inputs = [];
    for (const f of arr) {
      const buf = await f.arrayBuffer();
      inputs.push({ name: f.name, bytes: new Uint8Array(buf) });
    }
    await convertInputs(inputs);
  }

  btnSelectFiles.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => handleBrowserFileList(fileInput.files));

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    handleBrowserFileList(e.dataTransfer?.files);
  });

  document.querySelectorAll('[data-sample]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-sample');
      const sample = SAMPLE_STATEMENTS[key];
      if (!sample) return;
      convertInputs([{ name: sample.fileName, bytes: new TextEncoder().encode(sample.content) }]);
    });
  });

  const camtBatchDemo = document.getElementById('btn-camt-batch-demo');
  if (camtBatchDemo) {
    const demoStatus = document.getElementById('camt-batch-demo-status');
    camtBatchDemo.addEventListener('click', async () => {
      camtBatchDemo.disabled = true;
      demoStatus.textContent = 'Beispiel-Arbeitsmappe wird erstellt...';
      try {
        const statements = [SAMPLE_STATEMENTS.camt053_v02, SAMPLE_STATEMENTS.camt053_v08]
          .flatMap(({ fileName, content }) => parseCamt053(content, { fileName }).statements);
        const bytes = await buildStatementWorkbookBytes(statements);
        triggerBlobDownload(bytes, XLSX_MIME_TYPE, 'camt053-monatsabschluss-beispiel.xlsx');
        demoStatus.textContent = 'Beispiel-Arbeitsmappe erstellt.';
      } catch (error) {
        console.error('Unable to build CAMT.053 demo workbook', error);
        demoStatus.textContent = 'Die Beispiel-Arbeitsmappe konnte nicht erstellt werden.';
      } finally {
        camtBatchDemo.disabled = false;
      }
    });
  }

  templateSelect.addEventListener('change', () => {
    safeSetStorage(STORAGE_TEMPLATE_KEY, templateSelect.value);
    syncCustomPanelVisibility();
    if (lastInputs) convertInputs(lastInputs);
  });

  langSelect.addEventListener('change', () => {
    currentLang = langSelect.value;
    syncLanguageUi();
  });

  proToggleBtn.addEventListener('click', () => {
    proDrawer.classList.toggle('visible');
  });

  if (proUpsellHaveKey) {
    proUpsellHaveKey.addEventListener('click', () => {
      openProDrawerAndFocus();
    });
  }

  proForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    proStatusText.textContent = 'Verifying license key...';
    try {
      const check = await verifyProLicenseKey(proKeyInput.value);
      if (check.valid) {
        isPro = true;
        safeSetStorage(STORAGE_PRO_KEY, 'ACTIVE_OFFLINE_ECDSA');
        proKeyInput.value = '';
        proStatusText.textContent = 'PRO Lifetime license verified cryptographically offline on this browser.';
        syncLanguageUi();
        if (lastInputs) convertInputs(lastInputs);
      } else {
        proStatusText.textContent = check.reason || 'Invalid license key.';
      }
    } catch (err) {
      proStatusText.textContent = err?.message || 'License verification error.';
    }
  });

  function resolveBaseFilename() {
    const raw =
      lastResult?.statements?.[0]?.statementId ||
      lastResult?.invoices?.[0]?.invoiceNumber ||
      'localstatement-export';
    return String(raw).replace(/[^A-Za-z0-9_-]/g, '_');
  }

  btnDownloadXlsx.addEventListener('click', () => {
    if (!lastResult?.xlsxBytes) return;
    triggerBlobDownload(
      lastResult.xlsxBytes,
      XLSX_MIME_TYPE,
      `${resolveBaseFilename()}.xlsx`
    );
  });

  btnDownloadCsv.addEventListener('click', () => {
    if (!lastResult?.csvText) return;
    const prefix = lastResult.templateId === 'DATEV_EXTF' ? 'EXTF_' : '';
    triggerBlobDownload(lastResult.csvText, 'text/csv;charset=utf-8', `${prefix}${resolveBaseFilename()}.csv`);
  });

  if (btnDownloadPdf) {
    btnDownloadPdf.addEventListener('click', () => {
      if (!lastResult?.pdfBytes) return;
      triggerBlobDownload(lastResult.pdfBytes, 'application/pdf', `${resolveBaseFilename()}.pdf`);
    });
  }

  syncLanguageUi();
  syncCustomPanelVisibility();

  const defaultSample = document.body.getAttribute('data-default-sample');
  if (defaultSample && SAMPLE_STATEMENTS[defaultSample]) {
    const s = SAMPLE_STATEMENTS[defaultSample];
    convertInputs([{ name: s.fileName, bytes: new TextEncoder().encode(s.content) }]);
  }
}

if (typeof document !== 'undefined') {
  initApp();
}
