"""A model that answers EUR (or nothing) for a mail with dollar amounts only must not put dollars into euro fields."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "layerholm" / "ai"))
import extract_order  # noqa: E402


class ModelCurrencyTest(unittest.TestCase):
    def read(self, mail_text):
        answer = {"mail_type": "order_confirmation", "shop": "Shop", "order_number": "A1", "order_date": "2026-01-05",
                  "currency": "EUR", "items": [], "total": 25.0, "subtotal": None, "shipping_cost": None, "discount_total": None}
        original = extract_order.call_ollama
        extract_order.call_ollama = lambda _text: {"message": {"content": json.dumps(answer)}}
        try:
            return extract_order.extract_with_model(mail_text)[0]["orders"][0]
        finally:
            extract_order.call_ollama = original

    def test_dollar_mail(self):
        self.assertEqual(self.read("Nozzle $20.00\nTotal $25.00")["currency"], "USD")

    def test_euro_mail_with_a_dollar_voucher(self):
        self.assertEqual(self.read("Summe 25,00 €\nCode SAVE$5 USD")["currency"], "EUR")


    def test_other_currencies_override_a_euro_answer(self):
        cases = {"CHF": "Total CHF 24.50", "GBP": "Total £24.50", "PLN": "Razem 99,00 zł", "CZK": "Celkem 599 Kč",
                 "KR": "Total 249,00 kr", "SEK": "Summa 249 SEK", "AUD": "Total AUD 40.00", "HUF": "Összesen 12 990 Ft"}
        for code, text in cases.items():
            self.assertEqual(self.read(text)["currency"], code, text)

    def test_friday_without_a_year_is_not_the_franc(self):
        for day in ("24.12.", "24.12.2026", "4.12."):
            self.assertEqual(self.read(f"Datum Fr. {day}\nSumme 25,00 EUR\nTotal 25,00")["currency"], "EUR", day)
            self.assertEqual(extract_order.parsers.detect_currency([f"Fr. {day}"]), "EUR", day)
        self.assertEqual(extract_order.parsers.detect_currency(["Fr. 24.50"]), "CHF")

    def test_weekday_fr_is_not_the_franc(self):
        self.assertEqual(self.read("Lieferung Fr. 05.01.2026\nUSB-Kabel 6 Ft\nSumme 25,00 EUR")["currency"], "EUR")


def shop_mail(amount):
    """A Shopify confirmation whose amounts are written by amount()."""
    head = ["Von: Shop <no-reply@hozo.com>", "Betreff: Bestellung #1234 bestätigt", "Datum: 1.12.2026", "", "Bestellübersicht", "PLA Basic × 2", "Gold"]
    sums = [amount("49.80"), "Zwischensumme", amount("49.80"), "Versand", amount("5.00"), "Gesamt", amount("54.80"), ""]
    return "\n".join(head + sums)


class ParserCurrencyTest(unittest.TestCase):
    """The shop parser names the currency and reads the amounts in it, so the app can say them without booking them as euro."""

    def test_foreign_shop_mails(self):
        cases = {"CHF": lambda a: f"CHF {a}", "GBP": lambda a: f"£{a}", "PLN": lambda a: f"{a.replace('.', ',')} zł",
                 "KR": lambda a: f"{a} kr", "SEK": lambda a: f"{a} SEK", "EUR": lambda a: f"€{a}"}
        for code, amount in cases.items():
            order = extract_order.extract_with_parsers(shop_mail(amount))["orders"][0]
            read = (order["currency"], order["items"][0]["line_total"], order["shipping_cost"])
            self.assertEqual(read, (code, 49.8, 5.0), code)

    def test_swiss_thousands(self):
        order = extract_order.extract_with_parsers(shop_mail(lambda a: "CHF 1'249.50"))["orders"][0]
        self.assertEqual((order["currency"], order["items"][0]["line_total"]), ("CHF", 1249.5))


if __name__ == "__main__":
    unittest.main()
