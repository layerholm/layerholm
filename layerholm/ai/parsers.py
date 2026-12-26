#!/usr/bin/env python3
"""Rule-based parsers for shops with a fixed mail layout (no model needed).

Supported: SUNLU DE Store, Bambu Lab (EU shop), Amazon.de (order and shipping mails),
general Shopify shops (Polymaker, BIQU, HOZO, Filament Unger, Shelly ...) and
PayPal payment receipts.

All parsers expect text that was already cleaned with clean_mail() and return
a LIST of orders (one Amazon mail can contain several order numbers)
or None if the expected layout is not recognized. Then the model steps in.

Entry point from outside: parse_known_shop(text). Standard library only.
"""
import re
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Callable, Iterable, Optional, TypedDict, Union

# Needs Python 3.9 or newer (built-in types like dict[str, Any] in the hints).


class Item(TypedDict, total=False):
    """One item (see make_item). A normal dict at run time."""
    category: str
    name: str
    brand: Optional[str]
    material: Optional[str]
    color: Optional[str]
    diameter_mm: Optional[float]
    weight_g: Optional[int]
    quantity: int
    line_total: Optional[float]
    assumed: list[str]              # fields the code only assumed
    name_truncated: bool            # Amazon only: the title in the mail is shortened
    unit_price: Optional[float]     # comes from postprocess()


class Order(TypedDict, total=False):
    """One order (see new_order). A normal dict at run time."""
    mail_type: str
    shop: Optional[str]
    order_number: Optional[str]
    order_date: Optional[str]
    currency: str
    subtotal: Optional[float]
    shipping_cost: Optional[float]
    discount_total: Optional[float]
    total: Optional[float]
    items: list[Item]
    subtotal_items: float           # sum of the items before an order discount
    _warnings: list[str]            # comes from sanity_warnings()


RawItem = dict[str, Any]     # item as it was read raw from the mail
Parser = Callable[[str], Optional[list[Order]]]

# ------------------------------------------------------------------ Constants
# Categories and mail types (same values as in the schema in extract_order.py)
CATEGORY_FILAMENT = "filament"
CATEGORY_ACCESSORY = "accessory"
CATEGORY_SPARE_PART = "spare_part"
CATEGORY_OTHER = "other"
MAIL_CONFIRMATION = "order_confirmation"
MAIL_SHIPPING = "shipping_confirmation"
MAIL_PAYMENT_RECEIPT = "payment_receipt"
MAIL_OTHER = "other"
AMAZON_SHOP_NAME = "Amazon.de"

# Protection against deliberately huge mails: Python regex cannot be interrupted and
# gets quadratically slow on very long lines. Real mails stay far below this.
MAX_PARSER_INPUT_CHARS = 60_000    # real mails: at most about 11,000 characters
MAX_LINE_CHARS = 2_500             # real mails: longest line about 2,200 characters

HEADER_LINE_COUNT = 8              # header lines ("Von"/"Betreff"/"Datum") are at the very top
NEXT_LINE_LOOKAHEAD = 5            # the amount is at most a few lines below the label
GRAMS_PER_KG = 1000
MONEY_DECIMALS = 2                 # amounts are rounded to cents
CENTS_PER_EURO = 100
DEFAULT_SPOOL_WEIGHT_G = 1000      # default spool when the mail gives no weight
VALID_DIAMETERS_MM = (1.75, 2.85, 3.0)
MAX_NAME_WORDS = 6                 # product names are shortened to the first words
NAME_FALLBACK_CHARS = 40
AMAZON_TITLE_LOOKBACK = 4          # the title is up to 3 lines above "Verkauf durch"
AMAZON_DETAIL_LOOKAHEAD = 8        # quantity and price follow below "Verkauf durch"

KNOWN_BRANDS = ("SUNLU", "Polymaker", "Bambu Lab", "Bambu", "SainSmart", "E3D", "HOZO",
                "eSun", "Prusament", "Elegoo", "Creality", "Anycubic", "Overture",
                "Fiberlogy", "BIQU", "Jayo", "Kingroon")

OTHER_WORDS = ("worry-free", "early-access", "gutschein", "versicherung",
                   "insurance", "protection", "gratis")
FREE_WORDS = ("gratis", "free sample")
ACCESSORY_WORDS = ("entfeucht", "trockner", "duese", "düse", "nozzle", "hotend")
DISCOUNT_WORDS = ("discount", "rabatt")
SHOPIFY_SENDERS = ("biqu", "polymaker", "hozo", "unger", "shelly")

SECTION_NOISE = re.compile(r"^(Shipping items|Shipping not required items|_{5,}|Teil von:.*)$")
# Currencies besides euro and dollar, as shops write them: (code, sign or word). An amount with one of them is read, so the app
# can name it and ask for the euro amount; it must never end up in a euro field. Only "kr": one of the crowns.
FOREIGN_MARKS = (
    ("CHF", r"CHF|S?Fr\."), ("GBP", r"GBP|£"), ("PLN", r"PLN|zł"), ("CZK", r"CZK|Kč"), ("HUF", r"HUF|Ft"), ("SEK", r"SEK"),
    ("NOK", r"NOK"), ("DKK", r"DKK"), ("KR", r"kr"), ("JPY", r"JPY|¥"), ("CNY", r"CNY"), ("AUD", r"AUD"), ("CAD", r"CAD"),
    ("NZD", r"NZD"), ("RON", r"RON"), ("BGN", r"BGN"), ("TRY", r"TRY|₺"), ("HKD", r"HKD"), ("SGD", r"SGD"), ("INR", r"INR|₹"),
    ("KRW", r"KRW|₩"), ("BRL", r"BRL"), ("RUB", r"RUB|₽"), ("ILS", r"ILS|₪"), ("UAH", r"UAH|₴"),
)
NUMBER = r"(?:\d{1,3}(?:['’ \u00a0]\d{3})+(?:[.,]\d+)?|[\d.,]+)"
_FOREIGN = "|".join(mark for _code, mark in FOREIGN_MARKS)
# In front of a number "Fr." also means Friday: not in front of a date ("Fr. 24.12.", "Fr. 24.12.2026")
FRANC_FRONT = r"(?:SFr\.|Fr\.(?!\s?(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.))"
SIGN = rf"(?:[€$]|(?<![A-Za-z])(?:{_FOREIGN.replace('S?Fr' + chr(92) + '.', FRANC_FRONT)}))"
# behind the number: everything but "$"; "Ft" only behind large numbers (else "USB cable 6 Ft" would be money)
SIGN_AFTER = rf"(?:€|(?:{_FOREIGN.replace('|Ft', '')}|(?<=\d{{3}} )Ft)(?![A-Za-z]))"
AMOUNT = rf"(?:{SIGN}\s?{NUMBER}|(?<![\d.,]){NUMBER}\s?{SIGN_AFTER})"
CODE_WORDS = r"(?:EUR|USD|CHF|GBP|PLN|SEK|NOK|DKK|CZK|HUF)"
def _foreign_amount(mark):
    """An amount with this sign in front or behind. "Fr." also means Friday: in front of a number it needs two decimals and no date."""
    front = rf"(?:{mark})\s?\d"
    if mark == "CHF|S?Fr\\.":
        front = rf"CHF\s?\d|{FRANC_FRONT}\s?\d[\d'’]*[.,]\d{{2}}(?![.,]?\d)"
    if mark == "HUF|Ft":
        return re.compile(r"(?<![A-Za-z])HUF(?![A-Za-z])|\d{3}\s?Ft(?![A-Za-z])")
    return re.compile(rf"(?<![A-Za-z])(?:{front})|\d\s?(?:{mark})(?![A-Za-zäöü])")


FOREIGN_AMOUNTS = tuple((code, _foreign_amount(mark)) for code, mark in FOREIGN_MARKS)
# Amount of money alone on a line: "€24,99", "$5.19", "59,90 €", "-€16,87", "€47,93 EUR", "CHF 24.50"
MONEY_ONLY = re.compile(rf"^-?{AMOUNT}(?:\s?{CODE_WORDS})?$")
# (?<![\d.,]): the amount starts at the beginning of the number, not in the middle of it (otherwise quadratic runtime).
MONEY_TAIL = re.compile(rf"{AMOUNT}\s*$")
COUPON_WITH_PRICE = re.compile(rf"\(-(?:{SIGN}\s?)?{NUMBER}(?:\s?{SIGN_AFTER})?\)")
# Item line "Name × 2 Variante" (SUNLU and all Shopify shops use it)
ITEM_LINE = re.compile(r"^((?:\[[^\]]*\]\s*)*)(.+?)\s×\s(\d+)\s*(.*)$")
COLOR_ONLY_NOISE = re.compile(r"\d+(?:[.,]\d+)?\s?(?:mm|kg|g)", re.I)
MATERIAL_IN_NAME = re.compile(r"^(PLA\+?|PETG|ABS|ASA|TPU)\s+(.+)$")

# (material, pattern). Order matters: PLA+ is recognized and removed before PLA,
# otherwise "PLA+" would also count as "PLA".
MATERIAL_PATTERNS = (
    ("PLA+", r"PLA\s?\+|PLA\s?PLUS"),
    ("PETG", r"PETG"),
    ("ABS", r"\bABS\b"),
    ("ASA", r"\bASA\b"),
    ("TPU", r"\bTPU\b"),
    ("PVA", r"\bPVA\b"),
    ("HIPS", r"\bHIPS\b"),
    ("PA", r"\bPA\d*\b|NYLON|Nylon"),
    ("PC", r"\bPC\b"),
    ("PP", r"\bPP\b"),
    ("Sonstiges", r"PEBA|PCTG"),
    ("PLA", r"\bPLA\b|\bSILK\b"),
)


# ----------------------------------------------------------------- Numbers and text
def money(text: Optional[str]) -> Optional[float]:
    """'€14,28' / '€37.99 EUR' / '-€10,00' / '44.86€' / "CHF 1'249.00" -> float (or None)."""
    cleaned = re.sub(rf"{CODE_WORDS}|{SIGN}|{SIGN_AFTER}", "", text or "")
    cleaned = re.sub(r"['’ \u00a0]", "", cleaned)
    is_negative = cleaned.startswith("-")
    cleaned = normalize_decimal_separator(cleaned.lstrip("+-"))
    try:
        value = float(cleaned)
    except ValueError:
        return None
    return -value if is_negative else value


def round_money(amount: float) -> float:
    """Round a money amount commercially to cents (2,675 -> 2,68), not with Python round()
    (rounds to the even digit and suffers from floating point errors)."""
    quantum = Decimal(1).scaleb(-MONEY_DECIMALS)
    return float(Decimal(str(amount)).quantize(quantum, rounding=ROUND_HALF_UP))


# Thousands groups only: '1.234', '12,345', '1.234.567' (leading group 1-3 digits, no leading zero).
THOUSANDS_ONLY = re.compile(r"[1-9]\d{0,2}(?:[.,]\d{3})+")


def normalize_decimal_separator(number: str) -> str:
    """'1.234,56' (German) and '1,234.56' (English) -> '1234.56'.

    If both characters occur, the LAST one is the decimal separator. If there are only groups of exactly
    three digits ('1.234', '1,299', '12.345'), they are thousands separators. Otherwise a single
    comma counts as the decimal comma ('12,90') and a single dot as the decimal point ('37.99')."""
    has_comma, has_dot = "," in number, "." in number
    if has_comma and has_dot:
        decimal = "," if number.rfind(",") > number.rfind(".") else "."
        thousands = "." if decimal == "," else ","
        return number.replace(thousands, "").replace(decimal, ".")
    if THOUSANDS_ONLY.fullmatch(number):
        return re.sub(r"[.,]", "", number)
    return number.replace(",", ".") if has_comma else number


def price_in(line: Optional[str]) -> Optional[float]:
    """First amount with a leading euro sign ('€14,28', '-€2,00')."""
    match = re.search(r"(-?)€\s?([\d.,]+)", line or "")
    return money(match.group(1) + match.group(2)) if match else None


def price_any(line: Optional[str]) -> Optional[float]:
    """Like price_in, but also '$5.19', '59,90 €' and '-17,97 €'."""
    match = re.search(rf"(-?)\s?({AMOUNT})", line or "")
    if not match:
        return None
    return money(match.group(1) + match.group(2))


def abs_or_none(value: Optional[float]) -> Optional[float]:
    """Amount of a discount: negative in the mails, positive in the result."""
    return abs(value) if value is not None else None


def first_group(pattern: str, text: str) -> Optional[str]:
    """First group of the first match or None."""
    match = re.search(pattern, text)
    return match.group(1) if match else None


def iso_date(text: Optional[str]) -> Optional[str]:
    """'3.10.2026, 18:02' -> '2026-10-03' (or None)."""
    match = re.search(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", text or "")
    if not match:
        return None
    day, month, year = match.group(1), match.group(2), match.group(3)
    return f"{year}-{int(month):02d}-{int(day):02d}"


# ----------------------------------------------------------------- Mail header
def split_lines(text: str) -> list[str]:
    """Lines without surrounding whitespace (empty lines stay as empty strings)."""
    return [line.strip() for line in text.split("\n")]


def header(text: str) -> dict[str, str]:
    """Reads 'Von', 'Betreff' and 'Datum' from the first lines of the mail."""
    fields: dict[str, str] = {}
    for line in text.split("\n")[:HEADER_LINE_COUNT]:
        match = re.match(r"^(Von|Betreff|Datum):\s*(.*)$", line.strip())
        if match:
            fields[match.group(1)] = match.group(2).strip()
    return fields


def sender_name(fields: dict[str, str]) -> Optional[str]:
    """Display name of the sender ('SUNLU DE Store <x@y>' -> 'SUNLU DE Store')."""
    return fields.get("Von", "").split("<")[0].strip() or None


def first_nonempty_after(lines: list[str], index: int) -> str:
    """Next non-empty line below 'index' (the amount stands below its label)."""
    for j in range(index + 1, min(index + NEXT_LINE_LOOKAHEAD, len(lines))):
        if lines[j]:
            return lines[j]
    return ""


def find_item_section(lines: list[str], start_prefixes: Union[str, tuple[str, ...]],
                      is_end_line: Callable[[str], bool]) -> Optional[tuple[int, int]]:
    """Index of the line 'Bestelluebersicht' and of the subtotal (the items are in between)."""
    start = next((i for i, line in enumerate(lines) if line.startswith(start_prefixes)), None)
    if start is None:
        return None
    end = next((i for i in range(start, len(lines)) if is_end_line(lines[i])), None)
    if end is None:
        return None
    return start, end


# ----------------------------------------------------------------- Detection
def detect_materials(text: Optional[str]) -> list[str]:
    """All materials recognized in the text (PLA+ does not also count as PLA)."""
    remaining = text or ""
    found = []
    for material, pattern in MATERIAL_PATTERNS:
        if not re.search(pattern, remaining):
            continue
        found.append(material)
        if material == "PLA+":
            remaining = re.sub(pattern, " ", remaining)
    return found


def pick_material(*texts: Optional[str]) -> Optional[str]:
    """The first source with exactly ONE recognized material wins (ambiguous -> None)."""
    for text in texts:
        found = detect_materials(text)
        if len(found) == 1:
            return found[0]
    return None


def parse_weight(*texts: Optional[str]) -> Optional[int]:
    """Weight in grams from '1kg', '850 g', '0,5 kg' (first occurrence)."""
    for text in texts:
        match = re.search(r"(?<!\d)(\d+(?:[.,]\d+)?)\s?(kg|g)\b", text or "", re.I)
        if match:
            value = float(match.group(1).replace(",", "."))
            return round(value * GRAMS_PER_KG) if match.group(2).lower() == "kg" else round(value)
    return None


def find_valid_diameter(text: Optional[str]) -> Optional[float]:
    """First common diameter ('1,75 mm') in a text."""
    for match in re.finditer(r"(\d[.,]\d{1,2})\s?mm", text or "", re.I):
        value = float(match.group(1).replace(",", "."))
        if value in VALID_DIAMETERS_MM:
            return value
    return None


def parse_diameter(*texts: Optional[str]) -> Optional[float]:
    """Filament diameter; only common values count (0.4 mm nozzles are not filament)."""
    for text in texts:
        diameter = find_valid_diameter(text)
        if diameter is not None:
            return diameter
    return None


# A comma between two digits is a decimal comma ("0,4 mm", "1,5 kg") and never separates.
NAME_SEPARATOR = r"(?<!\d),|,(?!\d)| – | - "


def short_name(raw: Optional[str], drop: Iterable[str] = (), separator: str = NAME_SEPARATOR) -> str:
    """Short product name: without brand, weight, diameter and advertising text."""
    name = (raw or "").replace("™", "").replace("®", "")
    name = re.sub(r"^\s*(\[[^\]]*\]\s*)+", "", name)
    name = re.split(separator, name)[0]
    name = re.sub(r"\b\d+(?:[.,]\d+)?\s?(?:kg|g)\b", "", name, flags=re.I)
    name = re.sub(r"3D[- ]Druck\w*[- ]?", "", name, flags=re.I)
    name = re.sub(r"\b(?:1[.,]75|2[.,]85)\s?mm\b", "", name, flags=re.I)
    name = re.sub(r"\bFilament\b", "", name, flags=re.I)
    for word in drop:
        name = re.sub(r"\b" + re.escape(word) + r"\b", "", name, flags=re.I)
    name = re.sub(r"\s+", " ", name).strip(" -–,")
    name = re.sub(r"\s+(für|mit|von|fuer)$", "", name)
    words = name.split()
    if not words:
        return (raw or "").strip()[:NAME_FALLBACK_CHARS]
    return " ".join(words[:MAX_NAME_WORDS])


def clean_color(color: Optional[str]) -> Optional[str]:
    """Color without quantity and article number additions ('SILK Gold (10123)' -> 'Gold')."""
    if not color:
        return None
    color = re.sub(r"\b\d+\s?KG\b", "", color, flags=re.I)
    color = re.sub(r"^\s*SILK\s+", "", color, flags=re.I)
    color = re.sub(r"\s*\(\d{4,6}\)", "", color)
    color = re.sub(r"\s+", " ", color).strip(" /-")
    return color or None


def guess_brand(title: Optional[str]) -> Optional[str]:
    """Brand if the title starts with a known brand."""
    lowered = (title or "").lower()
    for brand in KNOWN_BRANDS:
        if lowered.startswith(brand.lower()):
            return brand
    return None


def brand_to_drop(brand: Optional[str]) -> tuple[str, ...]:
    """The brand is removed from the product name (it is in the field 'brand')."""
    return (brand,) if brand else ()


# ----------------------------------------------------------------- Result objects
def new_order(mail_type: str, shop: Optional[str], number: Optional[str],
              date: Optional[str]) -> Order:
    """Empty order; the respective parser fills in sums and items."""
    return {"mail_type": mail_type, "shop": shop, "order_number": number,
            "order_date": date, "currency": "EUR", "subtotal": None,
            "shipping_cost": None, "discount_total": None, "total": None, "items": []}


def make_item(category: str, name: str, quantity: int, line_total: Optional[float], *,
              brand: Optional[str] = None, material: Optional[str] = None,
              color: Optional[str] = None, diameter: Optional[float] = None,
              weight: Optional[int] = None) -> Item:
    """One item. 'assumed' lists fields the code has assumed (not from the mail)."""
    return {"category": category, "name": name, "brand": brand, "material": material,
            "color": color, "diameter_mm": diameter, "weight_g": weight,
            "quantity": quantity, "line_total": line_total, "assumed": []}


def is_accessory_item(name: str, material: Optional[str]) -> bool:
    """Accessory if the name contains an accessory word or neither a material nor 'Filament' occurs."""
    if any(word in name.lower() for word in ACCESSORY_WORDS):
        return True
    return not (material or "filament" in name.lower())


def assume_default_weight(item: Item) -> None:
    """If the mail names no weight, the standard spool applies; the app shows that as 'angenommen'."""
    item["weight_g"] = DEFAULT_SPOOL_WEIGHT_G
    item["assumed"].append("weight_g")


def raw_item_from_line(line: str, match: "re.Match[str]", empty_variant: Optional[str]) -> RawItem:
    """New raw item from a line 'Name × Menge Variante'."""
    return {"line": line, "name": match.group(2).strip(), "qty": int(match.group(3)),
            "variant": match.group(4).strip() or empty_variant, "prices": []}


def match_amount_line(line: str,
                      patterns: tuple[tuple["re.Pattern[str]", str], ...]
                      ) -> Optional[tuple[str, Optional[float]]]:
    """(field name, amount) for the first matching total line, otherwise None."""
    for pattern, field in patterns:
        match = pattern.match(line)
        if match:
            return field, money(match.group(1))
    return None


# ----------------------------------------------------------------------- Bambu
BAMBU_ITEM = re.compile(r"^(.+?) x (\d+)$")
BAMBU_PRICE = re.compile(r"^€([\d.,]+) EUR$")
BAMBU_DISCOUNT = re.compile(r"-€([\d.,]+) EUR$")
BAMBU_ARTICLE_NUMBER = re.compile(r"\(\d{4,6}\)")
BAMBU_TOTAL_PATTERNS = (
    (re.compile(r"^Zwischensumme\s+€([\d.,]+) EUR"), "subtotal"),
    (re.compile(r"^Versand\b.*€([\d.,]+) EUR$"), "shipping_cost"),
    (re.compile(r"^Gesamtsumme\s+€([\d.,]+) EUR"), "total"),
    (re.compile(r"^Sie haben gespart €([\d.,]+) EUR"), "discount_total"),
)


def parse_bambu(text: str) -> Optional[list[Order]]:
    """Bambu Lab EU shop: order confirmation (items as 'Name x Menge')."""
    lines = split_lines(text)
    fields = header(text)
    subject = fields.get("Betreff", "")
    if "bestätigt" not in subject.lower():
        return None
    section = find_item_section(lines, "Bestellübersicht",
                                lambda line: line.startswith("Zwischensumme"))
    if section is None:
        return None
    start, end = section
    raw_items = collect_bambu_items(lines[start + 1:end])
    if not raw_items:
        return None
    order = new_order(MAIL_CONFIRMATION, "Bambu Lab",
                      first_group(r"Bestellung\s+(\S+)", subject), iso_date(fields.get("Datum")))
    for line in lines[end:]:
        found = match_amount_line(line, BAMBU_TOTAL_PATTERNS)
        if found:
            order[found[0]] = found[1]
    order["items"] = [build_bambu_item(raw) for raw in raw_items]
    return [order]


def collect_bambu_items(body: list[str]) -> list[RawItem]:
    """Items with variant (first line below the name) and prices."""
    raw_items: list[RawItem] = []
    current: Optional[RawItem] = None
    for line in body:
        if not line:
            continue
        match = BAMBU_ITEM.match(line)
        if match and not BAMBU_PRICE.match(line):
            current = {"name": match.group(1).strip(), "qty": int(match.group(2)),
                       "variant": None, "prices": []}
            raw_items.append(current)
        elif current is not None:
            add_bambu_detail(current, line)
    return raw_items


def add_bambu_detail(current: RawItem, line: str) -> None:
    """Line below an item: price, discount (ignored) or variant."""
    price_match = BAMBU_PRICE.match(line)
    if price_match:
        current["prices"].append(money(price_match.group(1)))
        return
    if BAMBU_DISCOUNT.search(line):
        return                                   # discount line ("Kombi-Angebot -€x EUR")
    if current["variant"] is None:
        current["variant"] = line


def bambu_color(variant: str) -> Optional[str]:
    """Color is the variant part with article number, e.g. 'Jade White (10100)'."""
    color = None
    for part in variant.split(" / "):
        if BAMBU_ARTICLE_NUMBER.search(part):
            color = clean_color(part)
    return color


def build_bambu_item(raw: RawItem) -> Item:
    """Filament (variant contains 'Spule') or accessory of a Bambu item."""
    name, variant, quantity = raw["name"], raw["variant"] or "", raw["qty"]
    total = raw["prices"][0] if raw["prices"] else None   # first price = reduced one
    is_mystery_filament = "mystery box" in name.lower() and bool(detect_materials(name))
    if "Spule" not in variant and not is_mystery_filament:
        label = f"{name} ({variant})" if variant else name   # the variant distinguishes e.g. nozzles
        return make_item(CATEGORY_ACCESSORY, label, quantity, total, brand="Bambu Lab")
    material = "Sonstiges" if "support" in name.lower() else pick_material(name)
    weight = parse_weight(variant)
    item = make_item(CATEGORY_FILAMENT, name, quantity, total, brand="Bambu Lab", material=material,
                     color=bambu_color(variant), diameter=parse_diameter(variant), weight=weight)
    # Mystery boxes contain different spools: 1000 g is not a sensible assumption there.
    if weight is None and "mystery" not in name.lower():
        assume_default_weight(item)
    return item


# ---------------------------------------------------------------------- Amazon
AMAZON_ORDER_NUMBER = re.compile(r"^Bestellnr\.\s*([\d-]+)")
AMAZON_QUANTITY = re.compile(r"^Menge:\s*(\d+)")
# Unit price with or without a thousands dot: "13,59 €" and "1.099,00 €"
AMAZON_PRICE = re.compile(r"((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})\s?€")
AMAZON_SUM = re.compile(r"^Summe\s+([\d.,]+)\s?€")
# Amazon titles contain decimal commas ("0,4mm") and " - ": only ", " separates safely.
AMAZON_NAME_SEPARATOR = r",\s"
AMAZON_MAIL_TYPES = (("Bestellt", MAIL_CONFIRMATION), ("Versendet", MAIL_SHIPPING))


def amazon_mail_type(subject: str) -> Optional[str]:
    """Mail type from the subject ('Bestellt: ...' / 'Versendet: ...')."""
    for prefix, mail_type in AMAZON_MAIL_TYPES:
        if subject.startswith(prefix):
            return mail_type
    return None  # neither order nor shipping (e.g. advertising): no match


def parse_amazon(text: str) -> Optional[list[Order]]:
    """Amazon.de: one mail can contain several order numbers (one order each)."""
    lines = split_lines(text)
    fields = header(text)
    mail_type = amazon_mail_type(fields.get("Betreff", ""))
    if mail_type is None:
        return None
    orders = collect_amazon_orders(lines, mail_type, iso_date(fields.get("Datum")))
    result = [order for order in orders.values() if order["items"]]
    return result or None


def collect_amazon_orders(lines: list[str], mail_type: str,
                          date: Optional[str]) -> dict[str, Order]:
    """Orders by order number; items belong to the number named last."""
    orders: dict[str, Order] = {}
    current: Optional[Order] = None
    for index, line in enumerate(lines):
        number_match = AMAZON_ORDER_NUMBER.match(line)
        if number_match:
            number = number_match.group(1)
            current = orders.setdefault(number, new_order(mail_type, AMAZON_SHOP_NAME, number, date))
        elif current is None:
            continue
        elif line.startswith("Verkauf durch"):
            add_amazon_item(current, lines, index)
        elif AMAZON_SUM.match(line):
            current["total"] = money(AMAZON_SUM.match(line).group(1))
    return orders


def title_above(lines: list[str], index: int) -> str:
    """Product title: first non-empty line above 'Verkauf durch'."""
    for j in range(index - 1, max(index - AMAZON_TITLE_LOOKBACK, -1), -1):
        if lines[j]:
            return lines[j]
    return ""


def quantity_and_unit_price(lines: list[str], index: int) -> tuple[int, Optional[float]]:
    """Quantity ('Menge: 2', otherwise 1) and unit price below 'Verkauf durch'."""
    quantity = 1
    for j in range(index + 1, min(index + AMAZON_DETAIL_LOOKAHEAD, len(lines))):
        quantity_match = AMAZON_QUANTITY.match(lines[j])
        if quantity_match:
            quantity = int(quantity_match.group(1))
        price_match = AMAZON_PRICE.fullmatch(lines[j])
        if price_match:
            return quantity, money(price_match.group(1))
    return quantity, None


def build_amazon_item(title: str, quantity: int, unit_price: Optional[float]) -> Item:
    """Filament or accessory from title, quantity and unit price (Amazon states the unit price)."""
    title = title.rstrip(".… ").strip()      # Amazon shortens long titles with "..."
    material = pick_material(title)
    brand = guess_brand(title)
    name = short_name(title, brand_to_drop(brand), AMAZON_NAME_SEPARATOR)
    line_total = round_money(unit_price * quantity) if unit_price is not None else None
    if material or "filament" in title.lower():
        item = make_item(CATEGORY_FILAMENT, name, quantity, line_total, brand=brand, material=material,
                         diameter=parse_diameter(title), weight=parse_weight(title))
    else:
        item = make_item(CATEGORY_ACCESSORY, name, quantity, line_total, brand=brand)
    item["name_truncated"] = True            # the title in the mail is cut off
    return item


def to_cents(amount: Optional[float]) -> Optional[int]:
    """Amount in whole cents: floating point numbers must not be compared with ==."""
    return None if amount is None else round(amount * CENTS_PER_EURO)


def existing_unit_price_cents(item: Item) -> Optional[int]:
    """Unit price (in cents) of an already recorded item (from line total / quantity)."""
    if item["line_total"] is None or item["quantity"] < 1:
        return None
    return to_cents(item["line_total"] / item["quantity"])


def merge_amazon_duplicate(existing: Item, item: Item) -> None:
    """The same line once more: add up quantity and line total."""
    existing["quantity"] += item["quantity"]
    if existing["line_total"] is not None and item["line_total"] is not None:
        existing["line_total"] = round_money(existing["line_total"] + item["line_total"])


def add_amazon_item(order: Order, lines: list[str], index: int) -> None:
    """Read an item and append it; identical lines (name and price) are combined."""
    quantity, unit_price = quantity_and_unit_price(lines, index)
    item = build_amazon_item(title_above(lines, index), quantity, unit_price)
    for existing in order["items"]:
        same_name = existing["name"] == item["name"]
        if same_name and existing_unit_price_cents(existing) == to_cents(unit_price):
            merge_amazon_duplicate(existing, item)
            return
    order["items"].append(item)


# --------------------------------------------------------------- Shopify (general)
SHOPIFY_TOTAL_FIELDS = {"zwischensumme": "subtotal", "subtotal": "subtotal",
                        "versand": "shipping_cost", "shipping": "shipping_cost",
                        "gesamt": "total", "total": "total", "gesamtsumme": "total"}
SHOPIFY_ORDER_DISCOUNT_LABELS = ("bestellungsrabatt", "bestellrabatt", "order discount")
SHOPIFY_SUMMARY_START = ("Bestellübersicht", "Order summary")
SHOPIFY_SAVED = re.compile(r"^(?:Du hast|You saved)\s+(.+?)(?:\s+gespart)?$")
SHOPIFY_CUSTOMER_SECTION = ("Kundeninformationen", "Customer information")


def is_confirmation_subject(subject: str) -> bool:
    """Order confirmation (German 'bestätigt' / English 'confirmed')."""
    lowered = subject.lower()
    return "bestätigt" in lowered or "confirmed" in lowered


def shopify_order_number(subject: str) -> Optional[str]:
    """Order number from the subject ('#1234', otherwise 'Order 1234' / 'Bestellung 1234')."""
    return (first_group(r"#(\w+(?:-\w+)*)", subject)
            or first_group(r"(?:Order|Bestellung)\s+([\w-]+)", subject))


def detect_currency(summary_lines: list[str]) -> str:
    """Currency of the order area: USD for a dollar amount or the word USD (Biqu), another code for an amount in it, otherwise EUR.

    A single '$' (e.g. in a voucher code) is not enough: an amount must follow."""
    text = "\n".join(summary_lines)
    # "USD9.29" (Biqu) has no space before the number: word boundary only against letters.
    if re.search(r"\$\s?\d|\d\s?\$|(?<![A-Za-z])USD(?![A-Za-z])", text):
        return "USD"
    # an amount in another currency wins over a euro sign elsewhere: asking once too often is the safe side
    return next((code for code, pattern in FOREIGN_AMOUNTS if pattern.search(text)), "EUR")


def find_shopify_section(lines: list[str]) -> Optional[tuple[int, int]]:
    """Item area between 'Bestellübersicht'/'Order summary' and the subtotal."""
    return find_item_section(lines, SHOPIFY_SUMMARY_START,
                             lambda line: line.lower() in ("zwischensumme", "subtotal"))


def parse_shopify(text: str, shop_fallback: Optional[str] = None,
                  drop_words: tuple[str, ...] = ()) -> Optional[list[Order]]:
    """General Shopify order confirmation (German 'Bestellübersicht' / English 'Order summary').

    Reads the variant on the following line, a discount code with price on the same line (Polymaker),
    order discount before the subtotal, USD and the '59,90 €' notation.
    shop_fallback: shop name if the sender has no display name.
    drop_words: words (e.g. the brand of the shop) that are removed from product names.
    """
    lines = split_lines(text)
    fields = header(text)
    subject = fields.get("Betreff", "")
    if not is_confirmation_subject(subject):
        return None
    section = find_shopify_section(lines)
    if section is None:
        return None
    start, end = section
    raw_items, pre_discount = collect_shopify_items(lines[start + 1:end])
    if not raw_items:
        return None
    order = new_order(MAIL_CONFIRMATION, sender_name(fields) or shop_fallback,
                      shopify_order_number(subject), iso_date(fields.get("Datum")))
    order["currency"] = detect_currency(lines[start:])
    saved, post_discount = read_shopify_totals(order, lines, end)
    settle_shopify_discounts(order, pre_discount, post_discount, saved)
    order["items"] = [build_shopify_item(raw, drop_words) for raw in raw_items]
    return [order]


def parse_sunlu(text: str) -> Optional[list[Order]]:
    """SUNLU DE Store: the same Shopify template; the brand SUNLU is removed from the names."""
    return parse_shopify(text, shop_fallback="SUNLU DE Store", drop_words=("SUNLU",))


def collect_shopify_items(body: list[str]) -> tuple[list[RawItem], float]:
    """Items and the sum of the order discounts that stand BEFORE the subtotal."""
    raw_items: list[RawItem] = []
    current: Optional[RawItem] = None
    previous = ""
    pre_discount = 0.0
    for line in body:
        if not line:
            continue
        match = ITEM_LINE.match(line)
        if match:
            current = raw_item_from_line(line, match, None)
            raw_items.append(current)
        else:
            pre_discount += read_shopify_detail_line(current, line, previous)
        previous = line
    return raw_items, pre_discount


def read_shopify_detail_line(current: Optional[RawItem], line: str, previous: str) -> float:
    """Line below an item (price, discount code, variant). Returns an order discount."""
    if SECTION_NOISE.match(line):
        return 0.0
    if MONEY_ONLY.match(line):
        return apply_money_line(current, line, previous)
    if COUPON_WITH_PRICE.search(line):
        apply_coupon_line(current, line)
        return 0.0
    if wants_variant(current, line):
        current["variant"] = line
    return 0.0


def apply_money_line(current: Optional[RawItem], line: str, previous: str) -> float:
    """Amount alone on the line: item price, or (negative after 'Rabatt') order discount."""
    value = price_any(line)
    if value is None:
        return 0.0
    if value < 0:
        # Also "Bestellrabatt" / "Order discount": the discount word is not only at the start.
        return abs(value) if any(word in previous.lower() for word in DISCOUNT_WORDS) else 0.0
    if current is not None:
        current["prices"].append(value)
    return 0.0


def apply_coupon_line(current: Optional[RawItem], line: str) -> None:
    """'CODE (-€2,49) €24,99': the price after the code is the reduced item price."""
    tail = MONEY_TAIL.search(re.sub(r"\([^)]*\)", "", line))
    if current is not None and tail:
        current["prices"].append(price_any(tail.group(0)))


def wants_variant(current: Optional[RawItem], line: str) -> bool:
    """The first text line below the name (before the first price) is the variant."""
    return (current is not None and current["variant"] is None and not current["prices"]
            and not re.fullmatch(r"[\d.,]+", line)
            and not line.lower().startswith(DISCOUNT_WORDS))


def read_shopify_totals(order: Order, lines: list[str],
                        end: int) -> tuple[Optional[float], Optional[float]]:
    """Totals below the item list. Returns (saved, order discount after the subtotal)."""
    saved: Optional[float] = None
    post_discount: Optional[float] = None
    for index in range(end, len(lines)):
        line = lines[index]
        if line.startswith(SHOPIFY_CUSTOMER_SECTION):
            break
        next_line = first_nonempty_after(lines, index)
        field = SHOPIFY_TOTAL_FIELDS.get(line.lower())
        if field:
            order[field] = price_any(next_line)
        elif line.lower() in SHOPIFY_ORDER_DISCOUNT_LABELS:
            post_discount = abs_or_none(price_any(next_line))
        elif SHOPIFY_SAVED.match(line):
            saved = price_any(SHOPIFY_SAVED.match(line).group(1))
    return saved, post_discount


def settle_shopify_discounts(order: Order, pre_discount: float,
                             post_discount: Optional[float], saved: Optional[float]) -> None:
    """Total discount and (with a discount before the subtotal) sum of the items before the discount."""
    if pre_discount and order["subtotal"] is not None:
        order["subtotal_items"] = round_money(order["subtotal"] + pre_discount)
    if saved is not None:
        order["discount_total"] = saved       # "Du hast ... gespart" is the most exact value
        return
    summed = round_money(pre_discount + (post_discount or 0))
    order["discount_total"] = summed or None


def shopify_line_total(prices: list[Optional[float]], line_lower: str) -> Optional[float]:
    """Last price = reduced one. Without a price: free items cost 0, otherwise unknown."""
    if prices:
        return prices[-1]
    return 0.0 if any(word in line_lower for word in FREE_WORDS) else None


def build_shopify_item(raw: RawItem, drop_words: tuple[str, ...] = ()) -> Item:
    """Determine the category ('Sonstiges'/'Zubehoer'/'Filament') and fields of a Shopify item."""
    name, variant, quantity = raw["name"], raw["variant"] or "", raw["qty"]
    line_lower = raw["line"].lower()
    total = shopify_line_total(raw["prices"], line_lower)
    brand = guess_brand(name)
    label = short_name(name, brand_to_drop(brand) + drop_words)
    if any(word in line_lower for word in OTHER_WORDS):
        if "early-access" in line_lower:
            label = "Early-Access-Pass"
        return make_item(CATEGORY_OTHER, label, quantity, total)
    material = pick_material(variant, name)
    if is_accessory_item(name, material):
        return make_item(CATEGORY_ACCESSORY, label, quantity, total, brand=brand)
    return build_shopify_filament(name, variant, label, quantity, total, brand, material)


def build_shopify_filament(name: str, variant: str, label: str, quantity: int,
                           total: Optional[float], brand: Optional[str],
                           material: Optional[str]) -> Item:
    """Filament item; color from the variant, for shops without a variant from the name."""
    color = color_from_variant(variant)
    name_match = MATERIAL_IN_NAME.match(label)
    if color is None and not variant and name_match:
        # e.g. "PLA+ Leuchtgelb" (Filament Unger): material and color are in the name.
        label, color = name_match.group(1), clean_color(name_match.group(2))
    weight = parse_weight(variant, name)
    item = make_item(CATEGORY_FILAMENT, label, quantity, total, brand=brand, material=material,
                     color=color, diameter=parse_diameter(variant, name), weight=weight)
    if weight is None:
        assume_default_weight(item)
    return item


def color_from_variant(variant: str) -> Optional[str]:
    """Last part of a variant such as '1.75mm / 1kg / Dark Grey' (without size/material parts)."""
    if not variant:
        return None
    for part in reversed([p.strip() for p in variant.split(" / ")]):
        if COLOR_ONLY_NOISE.fullmatch(part):
            continue
        color = clean_color(part)                        # removes 'SILK ' and '1KG'
        if color and detect_materials(color) and len(color.split()) <= 2:
            continue                                     # pure material part, e.g. "PETG 1KG"
        return color
    return None


# ---------------------------------------------------------------------- PayPal
PAYPAL_SUBJECT = re.compile(r"^Beleg für Ihre Zahlung an (.+)$")


def find_paypal_discount(lines: list[str]) -> Optional[float]:
    """Discount below the label 'Rabatt' (last valid value), as a positive number."""
    discount = None
    for index, line in enumerate(lines):
        if line != "Rabatt":
            continue
        value = price_any(first_nonempty_after(lines, index))
        if value is not None:
            discount = abs(value)
    return discount


def parse_paypal(text: str) -> Optional[list[Order]]:
    """PayPal payment receipt. Deliberately WITHOUT items: they are already in the shop mail,
    the receipt only serves as a cross-check (merchant, amount, date) and must not book anything twice."""
    fields = header(text)
    payee_match = PAYPAL_SUBJECT.match(fields.get("Betreff", ""))
    total_match = re.search(r"Gesamtbetrag\s+([\d.,]+)\s?€", text)
    if not payee_match or not total_match:
        return None
    date_match = re.search(r"Transaktionsdatum\s+(\d{1,2}\.\d{1,2}\.\d{4})", text)
    subtotal_match = re.search(r"Zwischensumme\s+([\d.,]+)\s?€", text)
    date = iso_date(date_match.group(1)) if date_match else iso_date(fields.get("Datum"))
    order = new_order(MAIL_PAYMENT_RECEIPT, payee_match.group(1).strip(),
                      first_group(r"Bestellnummer\s+(\S+)", text), date)
    order["total"] = money(total_match.group(1))
    order["subtotal"] = money(subtotal_match.group(1)) if subtotal_match else None
    order["discount_total"] = find_paypal_discount(split_lines(text))
    return [order]


# ---------------------------------------------------------------------- Router
# (sender keywords, parser, source name); order = priority.
SENDER_PARSERS: tuple[tuple[tuple[str, ...], Parser, str], ...] = (
    (("sunlu.com", "sunlu de store"), parse_sunlu, "parser:sunlu"),
    (("bambulab", "bambu lab"), parse_bambu, "parser:bambu"),
    (("amazon",), parse_amazon, "parser:amazon"),
    (("paypal",), parse_paypal, "parser:paypal"),
    (SHOPIFY_SENDERS, parse_shopify, "parser:shopify"),
)


def looks_like_shopify(text: str) -> bool:
    """Unknown sender, but the Shopify template is recognizable."""
    return ("Bestellübersicht" in text or "Order summary" in text) and " × " in text


def select_parser(text: str) -> Optional[tuple[Parser, str]]:
    """Choose the parser by sender; otherwise Shopify if the template is recognizable."""
    sender = header(text).get("Von", "").lower()
    for keywords, parser, source in SENDER_PARSERS:
        if any(keyword in sender for keyword in keywords):
            return parser, source
    if looks_like_shopify(text):
        return parse_shopify, "parser:shopify"
    return None


def limit_input_size(text: str) -> Optional[str]:
    """Limits mail size and line length (protection against regex load); None = too large."""
    if len(text) > MAX_PARSER_INPUT_CHARS:
        return None
    return "\n".join(line[:MAX_LINE_CHARS] for line in text.split("\n"))


def parse_known_shop(text: str) -> tuple[Optional[list[Order]], Optional[str]]:
    """Returns (list_of_orders, source) or (None, None)."""
    text = limit_input_size(text)
    if text is None:
        return None, None            # too large for the parsers: the model shortens it itself
    selected = select_parser(text)
    if selected is None:
        return None, None
    parser, source = selected
    try:
        orders = parser(text)
    except Exception:
        # Deliberately broad: every unexpected layout (missing line, None calculation ...) should
        # not abort the whole evaluation but start the model as a fallback.
        orders = None
    return (orders, source) if orders else (None, None)
