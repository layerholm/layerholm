"""Small self-check for layerholm/ai (R18): pure functions from parsers.py and bridge.py, without network and without a model.

Run (from the repository folder): python3 -m unittest discover -s tests/python
Runs as part of tools/check.mjs; without Python, check.mjs reports a skip.
"""
import os
import sys
import types
import unittest

AI_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "layerholm", "ai")
sys.path.insert(0, os.path.abspath(AI_DIR))

import bridge  # noqa: E402
import extract_order  # noqa: E402
import parsers  # noqa: E402


class MoneyAmounts(unittest.TestCase):
    def test_money_reads_euro_formats(self):
        self.assertEqual(parsers.money("€14,28"), 14.28)
        self.assertEqual(parsers.money("-€10,00"), -10.0)
        self.assertEqual(parsers.money("44.86€"), 44.86)
        self.assertEqual(parsers.money("€37.99 EUR"), 37.99)
        self.assertIsNone(parsers.money("kein Betrag"))

    def test_round_money_rounds_commercially(self):
        self.assertEqual(parsers.round_money(2.675), 2.68)

    def test_decimal_separator(self):
        self.assertEqual(parsers.normalize_decimal_separator("1.234,56"), "1234.56")
        self.assertEqual(parsers.normalize_decimal_separator("1,234.56"), "1234.56")
        self.assertEqual(parsers.normalize_decimal_separator("1.234"), "1234")
        self.assertEqual(parsers.normalize_decimal_separator("12,90"), "12.90")
        self.assertEqual(parsers.normalize_decimal_separator("37.99"), "37.99")

    def test_iso_date(self):
        self.assertEqual(parsers.iso_date("3.10.2026, 18:02"), "2026-10-03")
        self.assertIsNone(parsers.iso_date("gestern"))
        self.assertIsNone(parsers.iso_date(None))


class Redaction(unittest.TestCase):
    def test_redact_removes_the_name_before_the_at_sign(self):
        self.assertEqual(bridge.redact("max@example.org"), "[E-Mail]@example.org")

    def test_ollama_outside_the_home_network_gets_a_redacted_mail(self):
        for redact, expected in ((True, "[E-Mail]@example.org"), (False, "max@example.org")):
            sent = []
            eo = types.SimpleNamespace(call_ollama=sent.append, clean_mail=lambda text: text)
            bridge.choose_model_call(eo, {"api": None, "redact": redact})
            eo.call_ollama("max@example.org")
            self.assertEqual(sent, [expected])

    def test_redact_leaves_normal_text_alone(self):
        self.assertEqual(bridge.redact("PLA Basic 1 kg"), "PLA Basic 1 kg")


class StoredWords(unittest.TestCase):
    """The words of mail_type and category are English; they are stored in ai_jobs.result and read by lib/ai/ai-assignment.js."""

    def test_mail_types_are_english(self):
        self.assertEqual([parsers.MAIL_CONFIRMATION, parsers.MAIL_SHIPPING, parsers.MAIL_PAYMENT_RECEIPT, parsers.MAIL_OTHER],
                         ["order_confirmation", "shipping_confirmation", "payment_receipt", "other"])

    def test_categories_are_english(self):
        self.assertEqual([parsers.CATEGORY_FILAMENT, parsers.CATEGORY_ACCESSORY, parsers.CATEGORY_SPARE_PART, parsers.CATEGORY_OTHER],
                         ["filament", "accessory", "spare_part", "other"])

    def test_amazon_subject_gives_the_new_mail_type(self):
        self.assertEqual(parsers.amazon_mail_type("Bestellt: Duese"), "order_confirmation")
        self.assertEqual(parsers.amazon_mail_type("Versendet: Duese"), "shipping_confirmation")
        self.assertIsNone(parsers.amazon_mail_type("Angebote"))


class OddAnswers(unittest.TestCase):
    """A model may answer with anything that is JSON (run 13, f13o): a German sentence or usable types, never a Python error."""

    MAIL = "Von: Shop <a@example.org>\nBetreff: Bestellung\nPLA 1 kg 19,99 EUR"

    def read(self, content, **more):
        original = extract_order.call_ollama
        extract_order.call_ollama = lambda mail: {"message": {"content": content}, **more}
        try:
            return extract_order.extract(self.MAIL)[0]["orders"][0]
        finally:
            extract_order.call_ollama = original

    def refused(self, content, words, **more):
        with self.assertRaises(Exception) as caught:
            self.read(content, **more)
        self.assertEqual(type(caught.exception).__name__, "AnswerError", repr(caught.exception))
        self.assertIn(words, str(caught.exception))

    def test_answers_that_are_no_order(self):
        for content in ["[1, 2]", "null", '"Bestellung"', "Gern! Hier ist die Bestellung", '{"items": "PLA"}', '{"items": [null, "PLA"]}',
                        "[" * 100000]:
            self.refused(content, "unbrauchbar")

    def test_empty_and_cut_off_answers(self):
        self.refused("", "ohne Inhalt")
        self.refused(None, "ohne Inhalt")
        self.refused('{"items": []}', "abgeschnitten", done_reason="length")

    def test_an_answer_without_any_order_is_flagged(self):
        for content in ["{}", '{"items": []}', '{"mail_type": "order_confirmation"}']:
            self.assertIn("Keine Positionen erkannt.", self.read(content)["_warnings"], content)

    def test_wrong_types_are_brought_to_the_right_ones(self):
        order = self.read('{"shop": {"name": "x"}, "order_number": 123456, "total": "19,99 EUR", "shipping_cost": [1],'
                          ' "items": [{"category": "filament", "name": ["PLA"], "quantity": "2", "line_total": "39,98", "weight_g": "viel"}]}')
        item = order["items"][0]
        self.assertEqual((order["shop"], order["order_number"], order["total"], order["shipping_cost"]), (None, "123456", 19.99, None))
        self.assertEqual((item["name"], item["quantity"], item["line_total"], item["weight_g"], item["unit_price"]), ("", 2, 39.98, None, 19.99))

    def test_huge_answer(self):
        class Huge:
            def read(self, size=-1):
                return b" " * (size if size > 0 else 3 * 1024 * 1024)
        with self.assertRaises(Exception) as caught:
            extract_order.read_answer(Huge())
        self.assertIn("zu groß", str(caught.exception))


class DecimalComma(unittest.TestCase):
    """A decimal comma never separates a product name (p16a-2), with every shop parser."""

    NAMES = ("Hartmetall-Duese 0,4 mm", "PLA+ 1,75 mm", "PLA+ 2,85 mm", "PETG 1,5 kg Schwarz")

    def test_short_name_keeps_the_number(self):
        for raw, expected in (("Hartmetall-Duese 0,4 mm", "Hartmetall-Duese 0,4 mm"), ("Düse gehärtet 0,6 mm", "Düse gehärtet 0,6 mm"),
                              ("Hotend 0,4 mm, gehärtet", "Hotend 0,4 mm"), ("Sunlu PLA+ 2,85 mm Schwarz", "Sunlu PLA+ Schwarz"),
                              ("PETG 1,5 kg Spule", "PETG Spule"), ("PLA Basic,Schwarz", "PLA Basic")):
            self.assertEqual(parsers.short_name(raw), expected, raw)

    def check(self, mail, count=1):
        orders, _ = parsers.parse_known_shop(mail)
        items = orders[0]["items"]
        self.assertEqual(len(items), count, mail)
        return items[0]

    def shop(self, sender, name):
        return (f"Von: {sender}\nBetreff: Bestellung #1 bestätigt\nDatum: 3.10.2026\n\nBestellübersicht\n\n"
                f"  {name} × 2\n\t€25,80\n\nZwischensumme\n€25,80\nGesamt\n€25,80 EUR\n")

    def test_shopify_and_sunlu(self):
        for sender in ("Polymaker <shop@polymaker.example>", "SUNLU DE Store <store@sunlu.com>"):
            self.assertEqual(self.check(self.shop(sender, "Hartmetall-Duese 0,4 mm"))["name"], "Hartmetall-Duese 0,4 mm")
            self.assertEqual(self.check(self.shop(sender, "PLA+ Filament 1,75 mm"))["diameter_mm"], 1.75)
            self.assertEqual(self.check(self.shop(sender, "PLA+ Filament 2,85 mm"))["diameter_mm"], 2.85)
            self.assertEqual(self.check(self.shop(sender, "PLA+ Filament 1,5 kg"))["weight_g"], 1500)

    def test_bambu(self):
        for name, variant, key, value in (("Hotend 0,4 mm", "0,4 mm", "name", "Hotend 0,4 mm (0,4 mm)"),
                                          ("PLA Basic", "Jade White (10100) / Mit Spule / 1,75 mm / 1kg", "diameter_mm", 1.75),
                                          ("PLA Basic", "Jade White (10100) / Mit Spule / 2,85 mm / 1kg", "diameter_mm", 2.85),
                                          ("PLA Basic", "Jade White (10100) / Mit Spule / 1,5 kg", "weight_g", 1500)):
            mail = ("Von: Bambu Lab <noreply@bambulab.com>\nBetreff: Bestellung eu1 bestätigt\nDatum: 3.10.2026\n\n"
                    f"Bestellübersicht\n\n{name} x 1\n{variant}\n€19,99 EUR\n\nZwischensumme €19,99 EUR\nGesamtsumme €19,99 EUR\n")
            self.assertEqual(self.check(mail)[key], value, variant)

    def test_amazon(self):
        for title, key, value in (("Hartmetall-Duese 0,4 mm, 2 Stück", "name", "Hartmetall-Duese 0,4 mm"),
                                  ("SUNLU PLA Filament 1,75 mm, Schwarz", "diameter_mm", 1.75),
                                  ("SUNLU PLA Filament 2,85 mm, Schwarz", "diameter_mm", 2.85),
                                  ("SUNLU PLA Filament 1,5 kg, Schwarz", "weight_g", 1500)):
            mail = ("Von: Amazon.de <bestellbestaetigung@amazon.de>\nBetreff: Bestellt: „Ware“\nDatum: 3.10.2026\n\n"
                    f"Bestellnr. 302-1234567-1234567\n\n{title}\nVerkauf durch Sunlu\nMenge: 1\n18,99 €\n\nSumme 18,99 €\n")
            self.assertEqual(self.check(mail)[key], value, title)

if __name__ == "__main__":
    unittest.main()
