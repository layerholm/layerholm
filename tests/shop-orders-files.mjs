// Invented shop export files for the tests, built after the described columns. No real person, shop or order.
export const SHOPIFY = `Name,Email,Financial Status,Paid at,Fulfillment Status,Currency,Shipping,Taxes,Total,Discount Amount,Created at,Lineitem quantity,Lineitem name,Li\
neitem price,Lineitem sku,Shipping Name,Shipping Street,Shipping City,Shipping Zip,Shipping Country,Shipping Phone,Cancelled at,Refunded Amount
#1001,erika@example.invalid,paid,2026-03-05 23:30:00 +0000,unfulfilled,EUR,4.90,4.77,29.90,0.00,2026-03-05 23:30:00 +0000,2,Vase,10.00,VASE-ROT,Erika Muster,Testweg 1,Mus\
terstadt,12345,DE,+49 000 111,,0.00
#1001,erika@example.invalid,,,,,,,,,,1,Clip,5.00,CLIP,,,,,,,,
#1002,max@example.invalid,pending,,unfulfilled,EUR,0.00,0.00,1234.50,0.00,2026-03-06 10:00:00 +0100,1,"Figur, groß",1234.50,,Max Beispiel,Probestr. 2,Testhausen,54321,DE,\
,,0.00
#1003,eva@example.invalid,refunded,2026-03-07 10:00:00 +0100,fulfilled,EUR,0.00,0.00,8.00,0.00,2026-03-07 10:00:00 +0100,1,=HYPERLINK("x"),8.00,,Eva Probe,Weg 3,Dorf,1111\
1,DE,,2026-03-08 09:00:00 +0100,8.00
`.replace('=HYPERLINK("x")', '"=HYPERLINK(""x"")"');

export const EBAY_DE = `
"Verkaufsprotokollnummer";"Bestellnummer";"Nutzername des Käufers";"Name des Käufers";"E-Mail des Käufers";"Name des Empfängers";"Adresse 1 des Empfängers";"Versand nach \
- Ort";"Versand nach - PLZ";"Versand nach - Land";"Artikelnummer";"Artikelbezeichnung";"Bestandseinheit";"Anzahl";"Verkauft für";"Verpackung und Versand";"Von eBay einbeh\
altene Steuer";"Gesamtbetrag";"Gesamtbetrag inkl. der von eBay eingezogenen Steuern und Gebühren";"Verkaufsdatum";"Zahlungsdatum";"Verschickt am - Datum";"Variantendetail\
s"
"11";"11-11111-11111";"kaeufer1";"Kim Test";"kim@example.invalid";"Kim Test";"Prüfgasse 4";"Ort";"22222";"Deutschland";"900000000001";"Halter";"";"1";"EUR 7,50";"EUR 2,00\
";"";"EUR 9,50";"Nein";"05-Mär-26";"05-Mär-26";"06-Mär-26";"Farbe:Blau"
"12";"12-22222-22222";"kaeufer2";"Lou Test";"lou@example.invalid";"Lou Test";"Prüfgasse 5";"Ort";"22222";"Österreich";"900000000002";"Deckel";"";"3";"EUR 4,00";"EUR 3,00"\
;"EUR 2,50";"EUR 17,50";"Ja";"07-Okt-26";"";"";""

2;"Datensätze heruntergeladen"
`;

export const ETSY_ITEMS = `Sale Date,Item Name,Buyer,Quantity,Price,Discount Amount,Shipping Discount,Order Shipping,Order Sales Tax,Currency,Transaction ID,Listing ID,Da\
te Paid,Date Shipped,Ship Name,Ship Address1,Ship City,Ship Zipcode,Ship Country,Order ID,Variations,SKU
03/15/26,Lamp,Sam Sample,1,20.00,0.00,0.00,5.00,4.00,USD,1,7001,03/15/26,,Sam Sample,1 Test Rd,Town,00000,United States,3000001,Color: Red,
03/15/26,Hook,Sam Sample,2,3.00,0.00,0.00,5.00,4.00,USD,2,7002,03/15/26,,Sam Sample,1 Test Rd,Town,00000,United States,3000001,,HOOK
`;
export const ETSY_ORDERS = `Sale Date,Order ID,Full Name,Number of Items,Date Shipped,Street 1,Ship City,Ship Zipcode,Ship Country,Currency,Order Value,Discount Amount,Sh\
ipping Discount,Shipping,Sales Tax,Order Total,Status,Adjusted Order Total
03/15/26,3000001,Sam Sample,3,,1 Test Rd,Town,00000,United States,USD,26.00,0.00,0.00,5.00,4.00,35.00,,0.00
`;
export const OTHER = `Nr;Wann;Ware;Stk;Einzel;Summe;Kunde
A-1;02.03.2026;Ring;1;1.234;1.234;Toni Test
`;
