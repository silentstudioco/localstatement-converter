/**
 * Built-in synthetic sample bank statements and EU EN 16931 electronic invoices
 * (100% fictional test IBANs, VAT IDs, and company names) for instant zero-upload
 * in-browser testing and pSEO landing demos.
 */

export const SAMPLE_STATEMENTS = Object.freeze({
  camt053_v08: {
    fileName: 'sample-sepa-camt053-v08.xml',
    kind: 'BANK_STATEMENT',
    label: 'ISO 20022 CAMT.053.001.08 (SEPA XML)',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt>
    <GrpHdr>
      <MsgId>MSG-2026-12-00081</MsgId>
      <CreDtTm>2026-12-13T18:30:00Z</CreDtTm>
    </GrpHdr>
    <Stmt>
      <Id>STMT-2026-12-V08</Id>
      <ElctrncSeqNb>12</ElctrncSeqNb>
      <Acct>
        <Id><IBAN>DE89370400440532013000</IBAN></Id>
        <Ccy>EUR</Ccy>
        <Ownr><Nm>Nordic Craft GmbH</Nm></Ownr>
        <Svcr><FinInstnId><BICFI>COBADEFFXXX</BICFI></FinInstnId></Svcr>
      </Acct>
      <Bal>
        <Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp>
        <Amt Ccy="EUR">12500.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Dt><Dt>2026-12-01</Dt></Dt>
      </Bal>
      <Bal>
        <Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp>
        <Amt Ccy="EUR">14685.55</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Dt><Dt>2026-12-13</Dt></Dt>
      </Bal>
      <Ntry>
        <Amt Ccy="EUR">2480.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-04</Dt></BookgDt>
        <ValDt><Dt>2026-12-04</Dt></ValDt>
        <AcctSvcrRef>BANKREF-9001</AcctSvcrRef>
        <BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>RCDT</Cd><SubFmlyCd>ESCT</SubFmlyCd></Fmly></Domn></BkTxCd>
        <NtryDtls>
          <TxDtls>
            <Refs>
              <EndToEndId>INV-2026-4410</EndToEndId>
              <UETR>97ed4827-7b6f-4491-a06f-b548d5a7512d</UETR>
            </Refs>
            <Amt Ccy="EUR">2480.00</Amt>
            <CdtDbtInd>CRDT</CdtDbtInd>
            <RltdPties>
              <Dbtr><Pty><Nm>AlpenLogistik AG</Nm></Pty></Dbtr>
              <DbtrAcct><Id><IBAN>AT611904300234573201</IBAN></Id></DbtrAcct>
            </RltdPties>
            <RmtInf>
              <Ustrd>Invoice INV-2026-4410 December freight</Ustrd>
              <Strd><CdtrRefInf><Ref>RF18539007547034</Ref></CdtrRefInf></Strd>
            </RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="EUR">294.45</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-09</Dt></BookgDt>
        <ValDt><Dt>2026-12-09</Dt></ValDt>
        <AcctSvcrRef>BANKREF-9002</AcctSvcrRef>
        <BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>ICDT</Cd><SubFmlyCd>ESCT</SubFmlyCd></Fmly></Domn></BkTxCd>
        <NtryDtls>
          <TxDtls>
            <Refs><EndToEndId>CLOUD-HOST-12</EndToEndId></Refs>
            <Amt Ccy="EUR">294.45</Amt>
            <CdtDbtInd>DBIT</CdtDbtInd>
            <RltdPties>
              <Cdtr><Pty><Nm>Baltic Hosting UAB</Nm></Pty></Cdtr>
              <CdtrAcct><Id><IBAN>LT121000011101001000</IBAN></Id></CdtrAcct>
            </RltdPties>
            <RmtInf><Ustrd>Dedicated Server 12/2026</Ustrd></RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`
  },
  camt053_v02: {
    fileName: 'sample-sepa-camt053-v02.xml',
    kind: 'BANK_STATEMENT',
    label: 'ISO 20022 CAMT.053.001.02 (Legacy SEPA XML)',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <GrpHdr>
      <MsgId>MSG-2026-12-00021</MsgId>
      <CreDtTm>2026-12-13T18:00:00Z</CreDtTm>
    </GrpHdr>
    <Stmt>
      <Id>STMT-2026-12-V02</Id>
      <LglSeqNb>45</LglSeqNb>
      <Acct>
        <Id><IBAN>LT121000011101001000</IBAN></Id>
        <Ccy>EUR</Ccy>
      </Acct>
      <Bal>
        <Tp><CdOrPrtry><Cd>PRCD</Cd></CdOrPrtry></Tp>
        <Amt Ccy="EUR">3100.50</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Dt><Dt>2026-12-01</Dt></Dt>
      </Bal>
      <Bal>
        <Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp>
        <Amt Ccy="EUR">3920.40</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Dt><Dt>2026-12-12</Dt></Dt>
      </Bal>
      <Ntry>
        <Amt Ccy="EUR">950.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts>BOOK</Sts>
        <BookgDt><Dt>2026-12-05</Dt></BookgDt>
        <ValDt><Dt>2026-12-05</Dt></ValDt>
        <AcctSvcrRef>LT-REF-501</AcctSvcrRef>
        <NtryDtls>
          <TxDtls>
            <Refs><EndToEndId>E2E-LT-881</EndToEndId></Refs>
            <AmtDtls><TxAmt><Amt Ccy="EUR">950.00</Amt></TxAmt></AmtDtls>
            <RltdPties>
              <Dbtr><Nm>UAB Siaures Prekyba</Nm></Dbtr>
              <DbtrAcct><Id><IBAN>NL91ABNA0417164300</IBAN></Id></DbtrAcct>
            </RltdPties>
            <RmtInf><Ustrd>Saskaita Nr. SP-2026-19</Ustrd></RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="EUR">130.10</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts>BOOK</Sts>
        <BookgDt><Dt>2026-12-10</Dt></BookgDt>
        <ValDt><Dt>2026-12-10</Dt></ValDt>
        <AcctSvcrRef>LT-REF-502</AcctSvcrRef>
        <NtryDtls>
          <TxDtls>
            <Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs>
            <RltdPties>
              <Cdtr><Nm>Baltic Fiber Networks UAB</Nm></Cdtr>
            </RltdPties>
            <RmtInf><Ustrd>Telekomunikaciju paslaugos</Ustrd></RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`
  },
  mt940_sepa: {
    fileName: 'sample-sepa-mt940.sta',
    kind: 'BANK_STATEMENT',
    label: 'SWIFT MT940 (.sta / GVC SEPA)',
    content: `:20:STARTUMS
:25:DE89370400440532013000
:28C:00018/001
:60F:C261201EUR5000,00
:61:2612031203C1250,75NTRFEREF-7741//BKREF-101
:86:166?00SEPA GUTSCHRIFT?20EREF+EREF-7741?21SVWZ+Rechnung 2026-904?30BFSWDE33BER?31AT611904300234573201?32Mueller Medientechnik GmbH
:61:2612081208D420,25NDDTEREF-8812//BKREF-102
:86:005?00SEPA LASTSCHRIFT?20EREF+EREF-8812?21MREF+MANDAT-55?22SVWZ+Miete Lagerhalle 12/2026?31NL91ABNA0417164300?32Gewerbepark Nord BV
:62F:C261213EUR5830,50
-`
  },
  xrechnung_ubl: {
    fileName: 'sample-xrechnung-peppol-ubl.xml',
    kind: 'EINVOICE_XML',
    label: 'XRechnung / Peppol UBL 2.1 E-Invoice',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>XR-2026-0842</cbc:ID>
  <cbc:IssueDate>2026-12-10</cbc:IssueDate>
  <cbc:DueDate>2026-12-24</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>991-12840-74</cbc:BuyerReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cbc:EndpointID schemeID="9930">DE123456788</cbc:EndpointID>
      <cac:PostalAddress>
        <cbc:StreetName>Industriestrasse 42</cbc:StreetName>
        <cbc:CityName>Muenchen</cbc:CityName>
        <cbc:PostalZone>80331</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE123456788</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Bergwerk Digitaltechnik GmbH</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PostalAddress>
        <cbc:StreetName>Hafenpromenade 19</cbc:StreetName>
        <cbc:CityName>Hamburg</cbc:CityName>
        <cbc:PostalZone>20457</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE111111125</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Nordsee Handelshaus KG</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cbc:PaymentID>XR-2026-0842</cbc:PaymentID>
    <cac:PayeeFinancialAccount>
      <cbc:ID>DE89370400440532013000</cbc:ID>
      <cac:FinancialInstitutionBranch><cbc:ID>COBADEFFXXX</cbc:ID></cac:FinancialInstitutionBranch>
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">281.20</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">1480.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">281.20</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">1480.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">1480.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1761.20</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1761.20</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="HUR">12</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">1200.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>Cloud Infrastructure Security Audit</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
  <cac:InvoiceLine>
    <cbc:ID>2</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">280.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>Automated EN 16931 Gateway Setup</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">280.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`
  },
  zugferd_cii: {
    fileName: 'sample-zugferd-facturx-cii.xml',
    kind: 'EINVOICE_XML',
    label: 'ZUGFeRD 2.2 / Factur-X (UN/CEFACT CII)',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
                          xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
                          xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>ZF-2026-3109</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261211</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Industrial Sensor Array S400</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedTradeLineAgreement>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>425.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedTradeLineAgreement>
      <ram:SpecifiedTradeDelivery><ram:BilledQuantity unitCode="C62">2</ram:BilledQuantity></ram:SpecifiedTradeDelivery>
      <ram:SpecifiedTradeLineSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>19</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>850.00</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedTradeLineSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>PO-88412</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>RheinSensorik GmbH</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>50667</ram:PostcodeCode>
          <ram:LineOne>Domkloster 8</ram:LineOne>
          <ram:CityName>Koeln</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE123456788</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Atelier Lumiere SAS</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>69002</ram:PostcodeCode>
          <ram:LineOne>Rue de la Republique 14</ram:LineOne>
          <ram:CityName>Lyon</ram:CityName>
          <ram:CountryID>FR</ram:CountryID>
        </ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery/>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:PaymentReference>ZF-2026-3109</ram:PaymentReference>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89370400440532013000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>161.50</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        <ram:BasisAmount>850.00</ram:BasisAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:RateApplicablePercent>19</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradePaymentTerms>
        <ram:DueDateDateTime><udt:DateTimeString format="102">20261228</udt:DateTimeString></ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>850.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>850.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">161.50</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>1011.50</ram:GrandTotalAmount>
        <ram:DuePayableAmount>1011.50</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`
  },
  ksef_fa2: {
    fileName: 'sample-ksef-fa2-invoice.xml',
    kind: 'EINVOICE_XML',
    label: 'Polish KSeF FA(2) Structured XML',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<Faktura>
  <Naglowek><KodFormularza kodSystemowy="FA (2)">FA</KodFormularza></Naglowek>
  <Podmiot1>
    <DaneIdentyfikacyjne><NIP>5261040828</NIP><Nazwa>Vistula Cloud Systems Sp. z o.o.</Nazwa></DaneIdentyfikacyjne>
    <Adres><KodKraju>PL</KodKraju><AdresL1>ul. Prosta 24</AdresL1><AdresL2>00-850 Warszawa</AdresL2></Adres>
  </Podmiot1>
  <Podmiot2>
    <DaneIdentyfikacyjne><NIP>7811897334</NIP><Nazwa>Baltic Logistics Polska S.A.</Nazwa></DaneIdentyfikacyjne>
    <Adres><KodKraju>PL</KodKraju><AdresL1>ul. Towarowa 12</AdresL1><AdresL2>61-896 Poznan</AdresL2></Adres>
  </Podmiot2>
  <Fa>
    <KodWaluty>PLN</KodWaluty>
    <P_1>2026-12-14</P_1>
    <P_2>FV/KSEF/2026/12/108</P_2>
    <RodzajFaktury>VAT</RodzajFaktury>
    <P_13_1>2400.00</P_13_1>
    <P_14_1>552.00</P_14_1>
    <P_15>2952.00</P_15>
    <FaWiersz>
      <NrWierszaFa>1</NrWierszaFa>
      <P_7>Audyt bezpieczenstwa i integracja KSeF API</P_7>
      <P_8A>HUR</P_8A>
      <P_8B>8</P_8B>
      <P_9A>300.00</P_9A>
      <P_11>2400.00</P_11>
      <P_12>23</P_12>
    </FaWiersz>
  </Fa>
</Faktura>`
  },
  ofx_sgml: {
    fileName: 'sample-bank-ofx1-sgml.ofx',
    kind: 'BANK_STATEMENT',
    label: 'OFX 1.02 SGML Bank Statement (.ofx)',
    content: `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:UTF-8
CHARSET:NONE
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
<SIGNONMSGSRSV1>
<SONRS>
<STATUS>
<CODE>0
<SEVERITY>INFO
</STATUS>
<DTSERVER>20261218180000
<LANGUAGE>ENG
<FI>
<ORG>Nordic Corporate Bank
<FID>1001
</FI>
</SONRS>
</SIGNONMSGSRSV1>
<BANKMSGSRSV1>
<STMTTRNRS>
<TRNUID>OFX-2026-12-8801
<STATUS>
<CODE>0
<SEVERITY>INFO
</STATUS>
<STMTRS>
<CURDEF>EUR
<BANKACCTFROM>
<BANKID>COBADEFFXXX
<ACCTID>DE89370400440532013000
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261201000000
<DTEND>20261218235959
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261205120000
<TRNAMT>1850.00
<FITID>FIT-20261205-001
<REFNUM>INV-2026-910
<NAME>Rhein Tech Solutions GmbH
<MEMO>Settlement Invoice INV-2026-910
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261211093000
<TRNAMT>-245.60
<FITID>FIT-20261211-002
<NAME>Baltic Cloud Infrastructure
<MEMO>Monthly Backup Storage 12/2026
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>9604.40
<DTASOF>20261218235959
</LEDGERBAL>
<BALLIST>
<BAL>
<NAME>OPENING
<DESC>Opening Ledger Balance
<BALTYPE>DOLLAR
<VALUE>8000.00
</BAL>
</BALLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`
  },
  qfx_xml: {
    fileName: 'sample-card-ofx2.qfx',
    kind: 'BANK_STATEMENT',
    label: 'QFX / OFX 2.x XML Card Statement (.qfx)',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="202" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>
<OFX>
  <SIGNONMSGSRSV1>
    <SONRS>
      <STATUS><CODE>0</CODE><SEVERITY>INFO</SEVERITY></STATUS>
      <DTSERVER>20261218193000</DTSERVER>
      <LANGUAGE>ENG</LANGUAGE>
      <FI><ORG>Continental Commercial Card</ORG><FID>2040</FID></FI>
    </SONRS>
  </SIGNONMSGSRSV1>
  <CREDITCARDMSGSRSV1>
    <CCSTMTTRNRS>
      <TRNUID>QFX-CC-2026-12</TRNUID>
      <STATUS><CODE>0</CODE><SEVERITY>INFO</SEVERITY></STATUS>
      <CCSTMTRS>
        <CURDEF>EUR</CURDEF>
        <CCACCTFROM><ACCTID>CC-4921-8800</ACCTID></CCACCTFROM>
        <BANKTRANLIST>
          <DTSTART>20261201000000</DTSTART>
          <DTEND>20261218235959</DTEND>
          <STMTTRN>
            <TRNTYPE>CREDIT</TRNTYPE>
            <DTPOSTED>20261203080000</DTPOSTED>
            <TRNAMT>200.00</TRNAMT>
            <FITID>QFX-FIT-20261203-01</FITID>
            <REFNUM>PMT-1203</REFNUM>
            <NAME>Card Settlement Transfer</NAME>
            <MEMO>Monthly corporate card repayment</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20261208141500</DTPOSTED>
            <TRNAMT>-310.50</TRNAMT>
            <FITID>QFX-FIT-20261208-02</FITID>
            <REFNUM>INV-8831</REFNUM>
            <NAME>Nordic Fiber Network</NAME>
            <MEMO>Dedicated business fiber line</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20261214112000</DTPOSTED>
            <TRNAMT>-85.30</TRNAMT>
            <FITID>QFX-FIT-20261214-03</FITID>
            <NAME>City Stationery Supply</NAME>
            <MEMO>Archive binders and A4 paper</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
        <LEDGERBAL>
          <BALAMT>-615.80</BALAMT>
          <DTASOF>20261218235959</DTASOF>
        </LEDGERBAL>
        <BALLIST>
          <BAL>
            <NAME>OPENING</NAME>
            <DESC>Opening Card Balance</DESC>
            <BALTYPE>DOLLAR</BALTYPE>
            <VALUE>-420.00</VALUE>
          </BAL>
        </BALLIST>
      </CCSTMTRS>
    </CCSTMTTRNRS>
  </CREDITCARDMSGSRSV1>
</OFX>`
  },
  qif_bank: {
    fileName: 'sample-ledger-bank.qif',
    kind: 'BANK_STATEMENT',
    label: 'QIF Bank Ledger Export (.qif)',
    content: `!Account
NDE89370400440532013000
TBank
$6050.60
^
!Type:Bank
D2026-12-01
T5000.00
POpening Balance
L[DE89370400440532013000]
^
D2026-12-06
T1240.50
NDEP-771
PAtelier Nord SARL
MConsulting retainer December
LRevenue:Consulting
^
D2026-12-12
T-189.90
NPOS-442
PEuroRail Business Travel
MTrain ticket Frankfurt-Koeln
LTravel:Rail
^`
  }
});
