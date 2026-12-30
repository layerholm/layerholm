// E-invoice in the UN/CEFACT CII format (Cross Industry Invoice, D16B) according to EN 16931 – this is the XML in a
// ZUGFeRD/Factur-X PDF (profile "EN 16931", also called "Comfort"). The XRechnung (UBL) is in invoice-ubl.js.
//
// Input: the frozen document d (invoice, cancellation invoice, credit note – see invoice.js), plus
//   cat   = tax category: S (standard), E (small business), K (intra-community), G (export)
//   notes = note texts (small business, tax exemption, reason, note …)
//   exempt = { code, reason } for K/G, reason for E
// The order of the elements follows the XML schema (CII D16B) – it is prescribed there.
// Checked with the KoSIT validator (scenario "EN16931 (CII)") – change the output only together with a new check.
// Long building blocks are joined via ${…} or + – the generated XML is identical character for character.
import { round2, germanDay, formatEuro } from '../util/util.js';

const CII_GUIDELINE = 'urn:cen.eu:en16931:2017';
const TYPE_CODE = { invoice: '380', cancellation: '381', credit_note: '381' };
const VAT_ID_RE = /^[A-Z]{2}[0-9A-Z]{2,13}$/;
/** Namespaces of the root element */
const CII_NAMESPACES = 'xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" '
  + 'xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" '
  + 'xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100"';

/**
 * Text for XML: escape special characters, remove control characters forbidden in XML (also used for the UBL in invoice-ubl.js).
 * @param {unknown} value
 * @returns {string}
 */
export const xmlText = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/** Amount with exactly two decimal places (commercially rounded). @param {number} value @returns {string} */
export const xmlAmount = (value) => round2(value).toFixed(2);
/**
 * Date in format 102 (YYYYMMDD).
 * @param {string|null|undefined} ymd "YYYY-MM-DD"
 * @returns {string}
 */
const date102 = (ymd) => String(ymd || '').replace(/-/g, '');
/**
 * Returns a date element in format 102.
 * @param {string} tag
 * @param {string} ymd
 * @param {'udt'|'qdt'} [ns] namespace
 * @returns {string} date element in format 102
 */
const date = (tag, ymd, ns = 'udt') => `<ram:${tag}><${ns}:DateTimeString format="102">${date102(ymd)}</${ns}:DateTimeString></ram:${tag}>`;

/**
 * Postal address (PostcodeCode, LineOne, CityName, CountryID – in this order).
 * @param {{ zip?: string, street?: string, city?: string, country?: string }} a
 * @returns {string}
 */
const address = (a) => `<ram:PostalTradeAddress>${a.zip ? `<ram:PostcodeCode>${xmlText(a.zip)}</ram:PostcodeCode>` : ''}`
  + `${a.street ? `<ram:LineOne>${xmlText(a.street)}</ram:LineOne>` : ''}${a.city ? `<ram:CityName>${xmlText(a.city)}</ram:CityName>` : ''}`
  + `<ram:CountryID>${xmlText(a.country || 'DE')}</ram:CountryID></ram:PostalTradeAddress>`;
/**
 * Email address as a CII element (empty without an address).
 * @param {string|null|undefined} email
 * @returns {string} empty without an address
 */
const emailUri = (email) => (email ? `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${xmlText(email)}</ram:URIID></ram:URIUniversalCommunication>` : '');
/**
 * Tax number or VAT ID (USt-IdNr.) as a CII element.
 * @param {string} id tax number or VAT ID (USt-IdNr.)
 * @param {'VA'|'FC'} scheme
 * @returns {string}
 */
const taxRegistration = (id, scheme) => `<ram:SpecifiedTaxRegistration><ram:ID schemeID="${scheme}">${xmlText(id)}</ram:ID></ram:SpecifiedTaxRegistration>`;
/**
 * Contact person with phone and email.
 * @param {string} name
 * @param {string} [phone]
 * @param {string} [email]
 * @returns {string} empty if nothing is known
 */
function contact(name, phone, email) {
  if (!(name || phone || email)) return '';
  const nameXml = name ? `<ram:PersonName>${xmlText(name)}</ram:PersonName>` : '';
  const phoneXml = phone
    ? `<ram:TelephoneUniversalCommunication><ram:CompleteNumber>${xmlText(phone)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>` : '';
  const emailXml = email ? `<ram:EmailURIUniversalCommunication><ram:URIID>${xmlText(email)}</ram:URIID></ram:EmailURIUniversalCommunication>` : '';
  return `<ram:DefinedTradeContact>${nameXml}${phoneXml}${emailXml}</ram:DefinedTradeContact>`;
}

/**
 * Returns the line items.
 * @param {any} d document
 * @param {string} cat tax category
 * @param {number} rate tax rate
 * @returns {string} line items
 */
function lineItems(d, cat, rate) {
  const lineTax = `<ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${cat}</ram:CategoryCode>`
    + `<ram:RateApplicablePercent>${rate}</ram:RateApplicablePercent></ram:ApplicableTradeTax>`;
  /**
   * Returns the price per piece.
   * @param {any} l
   * @returns {string} price per piece
   */
  const agreement = (l) => `<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${xmlAmount(l.piece)}</ram:ChargeAmount>`
    + '</ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>';
  /**
   * Returns tax and amount of the line item.
   * @param {any} l
   * @returns {string} tax and amount of the line item
   */
  const settlement = (l) => `<ram:SpecifiedLineTradeSettlement>${lineTax}<ram:SpecifiedTradeSettlementLineMonetarySummation>`
    + `<ram:LineTotalAmount>${xmlAmount(l.net)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>`;
  return d.lines.map((l) => `<ram:IncludedSupplyChainTradeLineItem>
<ram:AssociatedDocumentLineDocument><ram:LineID>${l.pos}</ram:LineID></ram:AssociatedDocumentLineDocument>
<ram:SpecifiedTradeProduct><ram:Name>${xmlText(l.text)}</ram:Name>${l.sub ? `<ram:Description>${xmlText(l.sub)}</ram:Description>` : ''}</ram:SpecifiedTradeProduct>
${agreement(l)}
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${xmlText(l.unit || 'H87')}">${l.qty}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
${settlement(l)}
</ram:IncludedSupplyChainTradeLineItem>`).join('\n');
}
/**
 * Seller: identifier (only without VAT ID), name, contact, address, email, tax numbers (VA = VAT ID / USt-IdNr., FC = tax number).
 * @param {any} f sender
 * @returns {string}
 */
function sellerParty(f) {
  // BR-CO-26 wants a seller identifier, a legal registration or a VAT ID. The tax number (scheme FC) is none of them: name it as identifier too
  const id = !f.vatid && f.taxno ? `<ram:ID>${xmlText(f.taxno)}</ram:ID>` : '';
  const taxIds = `${f.vatid ? taxRegistration(f.vatid, 'VA') : ''}${f.taxno ? taxRegistration(f.taxno, 'FC') : ''}`;
  return `<ram:SellerTradeParty>${id}<ram:Name>${xmlText(f.name)}</ram:Name>${contact(f.owner || '', f.phone, f.email)}${address(f)}${emailUri(f.email)}`
    + `${taxIds}</ram:SellerTradeParty>`;
}
/**
 * Buyer section of the CII XML.
 * @param {any} t recipient
 * @returns {string}
 */
function buyerParty(t) {
  const buyerVat = VAT_ID_RE.test(t.vat_id || '') ? taxRegistration(t.vat_id, 'VA') : '';
  const id = t.customer_no ? `<ram:ID>${xmlText(t.customer_no)}</ram:ID>` : '';
  return `<ram:BuyerTradeParty>${id}<ram:Name>${xmlText(t.name || 'Barverkauf')}</ram:Name>${contact(t.contact_person || '', '', '')}${address(t)}`
    + `${emailUri(t.email)}${buyerVat}</ram:BuyerTradeParty>`;
}
/**
 * Delivery: for tax-free deliveries abroad, delivery country (BR-IC-12) and delivery date (BR-IC-11) are mandatory.
 * @param {any} d document
 * @param {string} cat tax category
 * @returns {string}
 */
function headerDelivery(d, cat) {
  const t = d.to;
  const shipTo = cat === 'K' || cat === 'G' ? `<ram:ShipToTradeParty><ram:Name>${xmlText(t.name)}</ram:Name>${address(t)}</ram:ShipToTradeParty>` : '';
  const event = d.service_date ? `<ram:ActualDeliverySupplyChainEvent>${date('OccurrenceDateTime', d.service_date)}</ram:ActualDeliverySupplyChainEvent>` : '';
  return `<ram:ApplicableHeaderTradeDelivery>${shipTo}${event}</ram:ApplicableHeaderTradeDelivery>`;
}
/**
 * Payment: bank transfer (58, with IBAN), cash (10) or, for corrections, "not defined" (1).
 * @param {any} f sender
 * @param {boolean} credit credit note/cancellation
 * @returns {string}
 */
function paymentMeans(f, credit) {
  if (credit) return '<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>1</ram:TypeCode></ram:SpecifiedTradeSettlementPaymentMeans>';
  if (!f.iban) return '<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>10</ram:TypeCode></ram:SpecifiedTradeSettlementPaymentMeans>';
  const holder = f.holder ? `<ram:AccountName>${xmlText(f.holder)}</ram:AccountName>` : '';
  const account = `<ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${xmlText(f.iban.replace(/\s+/g, ''))}</ram:IBANID>${holder}</ram:PayeePartyCreditorFinancialAccount>`;
  const bank = f.bic ? `<ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>${xmlText(f.bic)}</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>` : '';
  return `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode>${account}${bank}</ram:SpecifiedTradeSettlementPaymentMeans>`;
}
/**
 * Tax in the header (order: CalculatedAmount, TypeCode, ExemptionReason, BasisAmount, CategoryCode, ExemptionReasonCode, Rate).
 * @param {any} d document
 * @param {string} cat
 * @param {number} rate
 * @param {{ code?: string, reason?: string }} exempt
 * @returns {string}
 */
function headerTax(d, cat, rate, exempt) {
  const reason = exempt.reason ? `<ram:ExemptionReason>${xmlText(exempt.reason)}</ram:ExemptionReason>` : '';
  const code = exempt.code ? `<ram:ExemptionReasonCode>${xmlText(exempt.code)}</ram:ExemptionReasonCode>` : '';
  return `<ram:ApplicableTradeTax><ram:CalculatedAmount>${xmlAmount(d.tax)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode>${reason}`
    + `<ram:BasisAmount>${xmlAmount(d.net)}</ram:BasisAmount><ram:CategoryCode>${cat}</ram:CategoryCode>${code}`
    + `<ram:RateApplicablePercent>${rate}</ram:RateApplicablePercent></ram:ApplicableTradeTax>`;
}
/**
 * Payment terms: for invoices the due date; for corrections a note (BR-CO-25 requires one of the two).
 * @param {any} d document
 * @param {boolean} credit
 * @returns {string}
 */
function paymentTerms(d, credit) {
  if (credit) return '<ram:SpecifiedTradePaymentTerms><ram:Description>Der Betrag wird verrechnet bzw. erstattet.</ram:Description></ram:SpecifiedTradePaymentTerms>';
  if (d.paid_on) return `<ram:SpecifiedTradePaymentTerms><ram:Description>Betrag erhalten am ${germanDay(d.paid_on)}.</ram:Description></ram:SpecifiedTradePaymentTerms>`;
  return `<ram:SpecifiedTradePaymentTerms><ram:Description>${dueText(d)}</ram:Description>`
    + `${d.due_date ? date('DueDateDateTime', d.due_date) : ''}</ram:SpecifiedTradePaymentTerms>`;
}
/** What is to be paid until when; names money that was received already. @param {any} d document @returns {string} */
export const dueText = (d) => (d.prepaid
  ? `Schon erhalten: ${formatEuro(d.prepaid)}. Noch ${formatEuro(round2(d.total - d.prepaid))} zahlbar bis ${germanDay(d.due_date)} ohne Abzug.`
  : `Zahlbar bis ${germanDay(d.due_date)} ohne Abzug.`);
/** Money received before the document was issued: all of it or a part. @param {any} d document @returns {number} */
export const prepaidOf = (d) => (d.paid_on ? d.total : d.prepaid || 0);
/**
 * Returns the totals.
 * @param {any} d document
 * @returns {string} totals
 */
const monetarySummation = (d) => '<ram:SpecifiedTradeSettlementHeaderMonetarySummation>'
  + `<ram:LineTotalAmount>${xmlAmount(d.net)}</ram:LineTotalAmount><ram:TaxBasisTotalAmount>${xmlAmount(d.net)}</ram:TaxBasisTotalAmount>`
  + `<ram:TaxTotalAmount currencyID="EUR">${xmlAmount(d.tax)}</ram:TaxTotalAmount><ram:GrandTotalAmount>${xmlAmount(d.total)}</ram:GrandTotalAmount>`
  // money received already is prepaid, only the rest is due (BR-CO-16, BR-CO-25)
  + (prepaidOf(d) ? `<ram:TotalPrepaidAmount>${xmlAmount(prepaidOf(d))}</ram:TotalPrepaidAmount>` : '')
  + `<ram:DuePayableAmount>${xmlAmount(d.total - prepaidOf(d))}</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>`;
/**
 * Returns the reference to the original invoice (empty without a reference)
 * @param {any} d document
 * @returns {string} reference to the original invoice (empty without a reference)
 */
const invoiceReference = (d) => (d.ref ? `<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${xmlText(d.ref.no)}</ram:IssuerAssignedID>`
  + `${d.ref.date ? date('FormattedIssueDateTime', d.ref.date, 'qdt') : ''}</ram:InvoiceReferencedDocument>` : '');

/**
 * CII XML (Factur-X EN 16931) for a frozen document.
 * @param {any} d  document (invoice.js)
 * @param {{ cat: string, notes?: string[], exempt?: { code?: string, reason?: string } }} tax  from taxInfo() in invoice-output.js
 * @returns {string}
 */
export function ciiXml(d, { cat, notes = [], exempt = {} }) {
  const f = d.from, t = d.to;
  const credit = d.type !== 'invoice';
  const rate = cat === 'S' ? d.vat : 0;
  const noteXml = notes.filter(Boolean).map((n) => `<ram:IncludedNote><ram:Content>${xmlText(n)}</ram:Content></ram:IncludedNote>`).join('');
  const buyerRef = t.buyer_ref || t.customer_no ? `<ram:BuyerReference>${xmlText(t.buyer_ref || t.customer_no)}</ram:BuyerReference>` : '';
  const settlement = `${credit ? '' : `<ram:PaymentReference>${xmlText(d.no)}</ram:PaymentReference>`}<ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>`
    + `${paymentMeans(f, credit || !!d.paid_on)}${headerTax(d, cat, rate, exempt)}${paymentTerms(d, credit)}${monetarySummation(d)}${invoiceReference(d)}`;
  const context = `<ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${CII_GUIDELINE}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice ${CII_NAMESPACES}>
<rsm:ExchangedDocumentContext>${context}</rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument><ram:ID>${xmlText(d.no)}</ram:ID><ram:TypeCode>${TYPE_CODE[d.type] || '380'}</ram:TypeCode>${date('IssueDateTime', d.date)}${noteXml}</rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>
${lineItems(d, cat, rate)}
<ram:ApplicableHeaderTradeAgreement>${buyerRef}${sellerParty(f)}${buyerParty(t)}</ram:ApplicableHeaderTradeAgreement>
${headerDelivery(d, cat)}
<ram:ApplicableHeaderTradeSettlement>${settlement}</ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
}
