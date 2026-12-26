// XRechnung 3.0 (UBL 2.1): Invoice 380 or CreditNote 381 from a frozen document – part of lib/billing/invoice.js.
// WARNING: approved by the KoSIT validator. Do not "improve" the order of the elements without checking again.
// Long building blocks are joined via ${…} – the generated XML is identical character for character.
import { germanDay } from '../util/util.js';
import { xmlText, xmlAmount } from './invoice-cii.js';
import { TYPES, VAT_ID_RE, isTaxFree } from './invoice-basics.js';

/**
 * @typedef {object} UblContext building blocks of a UBL document
 * @property {any} d document data
 * @property {any} f sender
 * @property {any} t recipient
 * @property {string} cat tax category (S, E, K, G)
 * @property {number} rate tax rate
 * @property {boolean} credit credit note/cancellation (CreditNote)
 * @property {'Invoice'|'CreditNote'} root
 * @property {string} exemptXml exemption reason as XML
 */
const CUSTOMIZATION_ID = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
const PROFILE_ID = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

/**
 * Returns the namespaces of the root element.
 * @param {string} root Invoice | CreditNote
 * @returns {string} namespaces of the root element
 */
const ublNamespaces = (root) => `xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" `
  + 'xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" '
  + 'xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"';
/**
 * Returns an amount in EUR.
 * @param {string} tag
 * @param {number} value
 * @returns {string} amount in EUR
 */
const ublEuro = (tag, value) => `<cbc:${tag} currencyID="EUR">${xmlAmount(value)}</cbc:${tag}>`;
/**
 * Tax number or VAT ID (USt-IdNr.) as a UBL element.
 * @param {string} companyId tax number or VAT ID (USt-IdNr.)
 * @param {'VAT'|'FC'} scheme
 * @returns {string}
 */
const ublTaxScheme = (companyId, scheme) => `<cac:PartyTaxScheme><cbc:CompanyID>${xmlText(companyId)}</cbc:CompanyID>`
  + `<cac:TaxScheme><cbc:ID>${scheme}</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`;
/**
 * Street (only if present), city, postcode, country – order according to the UBL schema.
 * @param {{ street?: string, city?: string, zip?: string }} address
 * @param {string} country
 * @returns {string}
 */
const ublAddressFields = (address, country) => `${address.street ? `<cbc:StreetName>${xmlText(address.street)}</cbc:StreetName>` : ''}`
  + `<cbc:CityName>${xmlText(address.city)}</cbc:CityName><cbc:PostalZone>${xmlText(address.zip)}</cbc:PostalZone>`
  + `<cac:Country><cbc:IdentificationCode>${xmlText(country)}</cbc:IdentificationCode></cac:Country>`;
/** Address as a UBL element. @param {{ street?: string, city?: string, zip?: string, country?: string }} address @returns {string} */
const ublPostalAddress = (address) => `<cac:PostalAddress>${ublAddressFields(address, address.country || 'DE')}</cac:PostalAddress>`;
/**
 * Tax category; only the one in the tax subtotal (TaxCategory) carries the exemption reason.
 * @param {UblContext} u
 * @param {'TaxCategory'|'ClassifiedTaxCategory'} tag
 * @returns {string}
 */
const ublTaxCategory = (u, tag) => `<cac:${tag}><cbc:ID>${u.cat}</cbc:ID><cbc:Percent>${u.rate}</cbc:Percent>${tag === 'TaxCategory' ? u.exemptXml : ''}`
  + `<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:${tag}>`;
/**
 * Returns the invoice reference including the line ending.
 * @param {any} ref reference (invoice for cancellation/credit note)
 * @returns {string} invoice reference including the line ending
 */
const ublBillingRef = (ref) => `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${xmlText(ref.no)}</cbc:ID>`
  + `<cbc:IssueDate>${xmlText(ref.date)}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>\n`;
/**
 * Returns the header up to the invoice reference.
 * @param {UblContext} u
 * @param {string[]} notes notes (cbc:Note)
 * @returns {string} header up to the invoice reference
 */
function ublHead(u, notes) {
  const { d, credit, root } = u;
  const typeTag = credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode';
  const billingRef = d.ref ? ublBillingRef(d.ref) : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<ubl:${root} ${ublNamespaces(root)}>
<cbc:CustomizationID>${CUSTOMIZATION_ID}</cbc:CustomizationID>
<cbc:ProfileID>${PROFILE_ID}</cbc:ProfileID>
<cbc:ID>${xmlText(d.no)}</cbc:ID>
<cbc:IssueDate>${xmlText(d.date)}</cbc:IssueDate>
${credit || d.paid_on ? '' : `<cbc:DueDate>${xmlText(d.due_date)}</cbc:DueDate>\n`}<cbc:${typeTag}>${TYPES[d.type].code}</cbc:${typeTag}>
${notes.map((n) => `<cbc:Note>${xmlText(n)}</cbc:Note>`).join('\n')}
<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
<cbc:BuyerReference>${xmlText(u.t.buyer_ref || u.t.customer_no || d.project || 'keine')}</cbc:BuyerReference>
${billingRef}`;
}
/**
 * Seller section of the XRechnung.
 * @param {any} f sender
 * @returns {string}
 */
function ublSupplierParty(f) {
  const contact = `<cac:Contact><cbc:Name>${xmlText(f.owner || f.name)}</cbc:Name><cbc:Telephone>${xmlText(f.phone)}</cbc:Telephone>`
    + `<cbc:ElectronicMail>${xmlText(f.email)}</cbc:ElectronicMail></cac:Contact>`;
  return `<cac:AccountingSupplierParty><cac:Party>
<cbc:EndpointID schemeID="EM">${xmlText(f.email)}</cbc:EndpointID>
<cac:PartyIdentification><cbc:ID>${xmlText(f.vatid || f.taxno)}</cbc:ID></cac:PartyIdentification>
<cac:PartyName><cbc:Name>${xmlText(f.name)}</cbc:Name></cac:PartyName>
${ublPostalAddress(f)}
${f.vatid ? ublTaxScheme(f.vatid, 'VAT') : ''}${f.taxno ? ublTaxScheme(f.taxno, 'FC') : ''}
<cac:PartyLegalEntity><cbc:RegistrationName>${xmlText(f.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
${contact}
</cac:Party></cac:AccountingSupplierParty>
`;
}
/**
 * Buyer section of the XRechnung.
 * @param {any} t recipient
 * @returns {string}
 */
function ublCustomerParty(t) {
  return `<cac:AccountingCustomerParty><cac:Party>
<cbc:EndpointID schemeID="EM">${xmlText(t.email)}</cbc:EndpointID>
${t.customer_no ? `<cac:PartyIdentification><cbc:ID>${xmlText(t.customer_no)}</cbc:ID></cac:PartyIdentification>` : ''}
<cac:PartyName><cbc:Name>${xmlText(t.name)}</cbc:Name></cac:PartyName>
${ublPostalAddress(t)}
${VAT_ID_RE.test(t.vat_id || '') ? ublTaxScheme(t.vat_id, 'VAT') : ''}
<cac:PartyLegalEntity><cbc:RegistrationName>${xmlText(t.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
${t.contact_person ? `<cac:Contact><cbc:Name>${xmlText(t.contact_person)}</cbc:Name></cac:Contact>` : ''}
</cac:Party></cac:AccountingCustomerParty>
`;
}
/**
 * Delivery: date, for tax-free deliveries abroad also the destination country (BR-IC-12).
 * @param {UblContext} u
 * @returns {string} empty if there is nothing to state
 */
function ublDelivery(u) {
  const { d, t } = u;
  const abroad = isTaxFree(u.cat);
  if (!d.service_date && !abroad) return '';
  const date = d.service_date ? `<cbc:ActualDeliveryDate>${xmlText(d.service_date)}</cbc:ActualDeliveryDate>` : '';
  const location = abroad ? `<cac:DeliveryLocation><cac:Address>${ublAddressFields(t, t.country)}</cac:Address></cac:DeliveryLocation>` : '';
  return `<cac:Delivery>${date}${location}</cac:Delivery>\n`;
}
/**
 * Returns the account for the bank transfer.
 * @param {any} f sender
 * @returns {string} account for the bank transfer
 */
function ublPayeeAccount(f) {
  const name = f.holder ? `<cbc:Name>${xmlText(f.holder)}</cbc:Name>` : '';
  const bank = f.bic ? `<cac:FinancialInstitutionBranch><cbc:ID>${xmlText(f.bic)}</cbc:ID></cac:FinancialInstitutionBranch>` : '';
  return `<cac:PayeeFinancialAccount><cbc:ID>${xmlText(String(f.iban).replace(/\s+/g, ''))}</cbc:ID>${name}${bank}</cac:PayeeFinancialAccount>`;
}
/** Payment means of the XRechnung (bank transfer with IBAN/BIC). @param {UblContext} u @returns {string} */
function ublPaymentMeans(u) {
  const { d, f } = u;
  // Credit note/cancellation: we do not know the customer's account – code 30/58 requires one (BR-DE-23-a), hence 1 = "not defined"
  if (u.credit || d.paid_on) return '<cac:PaymentMeans><cbc:PaymentMeansCode>1</cbc:PaymentMeansCode></cac:PaymentMeans>';
  if (!f.iban) return '<cac:PaymentMeans><cbc:PaymentMeansCode>10</cbc:PaymentMeansCode></cac:PaymentMeans>'; // without IBAN: cash
  return `<cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cbc:PaymentID>${xmlText(d.no)}</cbc:PaymentID>${ublPayeeAccount(f)}</cac:PaymentMeans>`;
}
// Payment terms: mandatory also for credit note/cancellation as long as an amount is open (BR-CO-25) – a
// CreditNote has no due date, so a text (as in the CII version)
/** Payment terms of the XRechnung (credit note: amount is transferred). @param {UblContext} u @returns {string} */
const ublPaymentTerms = (u) => `<cac:PaymentTerms><cbc:Note>${u.credit ? 'Der Betrag wird verrechnet bzw. erstattet.'
  : u.d.paid_on ? `Betrag erhalten am ${germanDay(u.d.paid_on)}.` : `Zahlbar bis ${germanDay(u.d.due_date)} ohne Abzug.`}</cbc:Note></cac:PaymentTerms>`;
/**
 * Returns the line items.
 * @param {UblContext} u
 * @returns {string} line items
 */
function ublLines(u) {
  const lineTag = u.credit ? 'CreditNoteLine' : 'InvoiceLine', qtyTag = u.credit ? 'CreditedQuantity' : 'InvoicedQuantity';
  /**
   * Item section of a UBL line item.
   * @param {any} l line item
   * @returns {string}
   */
  const item = (l) => `<cac:Item>${l.sub ? `<cbc:Description>${xmlText(l.sub)}</cbc:Description>` : ''}<cbc:Name>${xmlText(l.text)}</cbc:Name>`
    + `${ublTaxCategory(u, 'ClassifiedTaxCategory')}</cac:Item>`;
  return u.d.lines.map((l) => `<cac:${lineTag}><cbc:ID>${l.pos}</cbc:ID><cbc:${qtyTag} unitCode="${xmlText(l.unit || 'H87')}">${l.qty}</cbc:${qtyTag}>`
    + `${ublEuro('LineExtensionAmount', l.net)}${item(l)}<cac:Price>${ublEuro('PriceAmount', l.piece)}</cac:Price></cac:${lineTag}>`).join('');
}
/**
 * Returns tax and total amounts.
 * @param {UblContext} u
 * @returns {string} tax and total amounts
 */
function ublTotals(u) {
  const { d } = u;
  const taxTotal = `<cac:TaxTotal>${ublEuro('TaxAmount', d.tax)}<cac:TaxSubtotal>${ublEuro('TaxableAmount', d.net)}${ublEuro('TaxAmount', d.tax)}`
    + `${ublTaxCategory(u, 'TaxCategory')}</cac:TaxSubtotal></cac:TaxTotal>`;
  // already paid: the whole amount is prepaid, nothing is due (BR-CO-16, BR-CO-25)
  const paid = d.paid_on ? ublEuro('PrepaidAmount', d.total) : '';
  const monetary = `<cac:LegalMonetaryTotal>${ublEuro('LineExtensionAmount', d.net)}${ublEuro('TaxExclusiveAmount', d.net)}`
    + `${ublEuro('TaxInclusiveAmount', d.total)}${paid}${ublEuro('PayableAmount', d.paid_on ? 0 : d.total)}</cac:LegalMonetaryTotal>`;
  return `${taxTotal}\n${monetary}`;
}
/**
 * Complete UBL document (Invoice or CreditNote); empty lines are removed.
 * @param {any} d document data (from, to, lines, amounts)
 * @param {{ cat: string, notes: string[], exempt: { code?: string, reason?: string } }} tax tax category, notes, exemption reason
 * @returns {string} XML
 */
export function ublDocument(d, { cat, notes, exempt }) {
  const credit = d.type !== 'invoice';
  // Category E (small business) only with text, without VATEX code; K/G (intra-community/export) with code
  const codeXml = exempt.code ? `<cbc:TaxExemptionReasonCode>${exempt.code}</cbc:TaxExemptionReasonCode>` : '';
  const exemptXml = codeXml + (exempt.reason ? `<cbc:TaxExemptionReason>${xmlText(exempt.reason)}</cbc:TaxExemptionReason>` : '');
  /** @type {UblContext} */
  const u = { d, f: d.from, t: d.to, cat, rate: cat === 'S' ? d.vat : 0, credit, root: credit ? 'CreditNote' : 'Invoice', exemptXml };
  const text = `${ublHead(u, notes)}${ublSupplierParty(u.f)}${ublCustomerParty(u.t)}${ublDelivery(u)}${ublPaymentMeans(u)}
${ublPaymentTerms(u)}
${ublTotals(u)}
${ublLines(u)}
</ubl:${u.root}>
`;
  return text.replace(/\n\s*\n/g, '\n');
}
