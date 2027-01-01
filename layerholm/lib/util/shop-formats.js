// The export files of the shops the app knows: which columns mean what. Sources: see docs of the change (Shopify and eBay name
// their columns in their help centres; Etsy does not, its columns follow exports described by others).

/** Columns of an eBay order report. The German and the English report have the same build. */
const ebay = (/** @type {Record<string, string[]>} */ cols) => ({ channel: 'eBay', cols });

export const SHOP_FORMATS = [
  { id: 'shopify', label: 'Shopify, Bestellungen', channel: 'Shopify', need: ['name', 'lineitem name', 'lineitem quantity'], cols: {
    no: ['name'], date: ['created at'], item: ['lineitem name'], qty: ['lineitem quantity'], unit: ['lineitem price'], sku: ['lineitem sku'],
    lineDiscount: ['lineitem discount'], total: ['total'], shipping: ['shipping'], discount: ['discount amount'], currency: ['currency'],
    status: ['financial status'], cancelled: ['cancelled at'], refunded: ['refunded amount'], paidDate: ['paid at'],
    fulfilled: ['fulfillment status'], note: ['notes'], noteExtra: ['note attributes'], country: ['shipping country', 'billing country'], name: ['shipping name', 'billing name'],
    street: ['shipping street', 'shipping address1', 'billing street', 'billing address1'], zip: ['shipping zip', 'billing zip'],
    city: ['shipping city', 'billing city'], email: ['email'], phone: ['shipping phone', 'billing phone', 'phone'] } },
  { id: 'etsy-items', label: 'Etsy, Datei „Order Items“', channel: 'Etsy', need: ['order id', 'item name', 'quantity'], cols: {
    no: ['order id'], date: ['sale date'], item: ['item name'], qty: ['quantity'], unit: ['price'], sku: ['sku'], variant: ['variations'],
    itemKey: ['listing id'], lineDiscount: ['discount amount'], shipping: ['order shipping'], shipDiscount: ['shipping discount'],
    tax: ['order sales tax'], currency: ['currency'], paidDate: ['date paid'], shippedDate: ['date shipped'], country: ['ship country'],
    name: ['ship name'], street: ['ship address1'], zip: ['ship zipcode'], city: ['ship city'] } },
  { id: 'etsy-orders', label: 'Etsy, Datei „Orders“', channel: 'Etsy', need: ['order id', 'sale date', 'order total'], cols: {
    no: ['order id'], date: ['sale date'], count: ['number of items'], total: ['order total'], shipping: ['shipping'],
    discount: ['discount amount'], shipDiscount: ['shipping discount'], tax: ['sales tax'], adjusted: ['adjusted order total'],
    currency: ['currency'], status: ['status'], shippedDate: ['date shipped'], country: ['ship country'], name: ['full name'],
    street: ['street 1'], zip: ['ship zipcode'], city: ['ship city'] } },
  { id: 'ebay-de', label: 'eBay, Bestellbericht (deutsch)', need: ['bestellnummer', 'artikelbezeichnung', 'anzahl'], ...ebay({
    no: ['bestellnummer', 'verkaufsprotokollnummer'], date: ['verkaufsdatum'], item: ['artikelbezeichnung'], qty: ['anzahl'],
    unit: ['verkauft für'], sku: ['bestandseinheit'], variant: ['variantendetails'], itemKey: ['artikelnummer'], total: ['gesamtbetrag'],
    shipping: ['verpackung und versand'], tax: ['von ebay einbehaltene steuer'],
    taxIncluded: ['gesamtbetrag inkl. der von ebay eingezogenen steuern und gebühren'], paidDate: ['zahlungsdatum'],
    shippedDate: ['verschickt am - datum'], note: ['hinweis des käufers'], country: ['versand nach - land', 'land des käufers'], name: ['name des empfängers'],
    street: ['adresse 1 des empfängers'], zip: ['versand nach - plz'], city: ['versand nach - ort'], email: ['e-mail des käufers'],
    phone: ['telefonnummer des empfängers'] }) },
  { id: 'ebay-en', label: 'eBay, Bestellbericht (englisch)', need: ['order number', 'item title', 'quantity'], ...ebay({
    no: ['order number', 'sales record number'], date: ['sale date'], item: ['item title'], qty: ['quantity'], unit: ['sold for'],
    sku: ['custom label'], variant: ['variation details'], itemKey: ['item number'], total: ['total price'],
    shipping: ['shipping and handling'], tax: ['ebay collected tax'], taxIncluded: ['ebay collected tax and fees included in total'],
    paidDate: ['paid on date'], shippedDate: ['shipped on date'], note: ['buyer note'], country: ['ship to country', 'buyer country'], name: ['ship to name'],
    street: ['ship to address 1'], zip: ['ship to zip/postal code', 'ship to zip'], city: ['ship to city'], email: ['buyer email'],
    phone: ['ship to phone'] }) },
];

/** Fields a person can assign in "Andere Datei": field → label. */
export const OWN_FIELDS = { no: 'Bestellnummer', date: 'Datum', item: 'Artikel', qty: 'Menge', unit: 'Preis je Stück', total: 'Gesamtbetrag',
  shipping: 'Versandkosten', discount: 'Rabatt', currency: 'Währung', status: 'Status', country: 'Land', name: 'Name des Käufers',
  street: 'Straße', zip: 'PLZ', city: 'Ort', email: 'E-Mail', phone: 'Telefon', note: 'Nachricht des Käufers' };
/** Fields "Andere Datei" cannot do without. */
export const OWN_REQUIRED = ['no', 'item'];
