#!/usr/bin/env python3
"""Bridge Layerholm (Node) -> extract_order.py / parsers.py.

Reads a JSON object from stdin and writes a JSON object to stdout:
  in:   {"mode": "parse" | "llm", "text": "...", "url": "...", "model": "...",
         "threads": 12, "timeout": 900}
  out:  {"ok": true, "source": "parser:sunlu" | "llm" | null, "orders": [...], "stats": {...}}
        {"ok": false, "error": "..."}

mode "parse": only the shop parsers (milliseconds). source = null if no parser matches.
mode "llm":   extract() as in the original (parsers first, otherwise the model).

extract_order.py and parsers.py stay unchanged and can simply be replaced.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

ANTHROPIC_VERSION = "2023-06-01"


def redact(text):
    """Remove personal data before the text goes to an outside provider."""
    text = re.sub(r"(?im)^[ \t]*(Liefer|Rechnungs|Versand|Kunden|Shipping|Billing|Delivery)[- ]?"
                  r"(adresse|anschrift|address|information(en)?)[^\n]*\n(?:[^\n]+\n?){0,8}",
                  "[Adresse entfernt]\n", text)
    # Recipient header lines (name and address of the buyer)
    text = re.sub(r"(?im)^([ \t]*(?:An|To|Cc|Empf(?:ae|ä)nger))[ \t]*:.*$", r"\1: [entfernt]", text)
    # Greeting with a name ("Hallo Max Mustermann," / "Sehr geehrter Herr Muster")
    text = re.sub(r"(?im)^([ \t]*(?:hallo|hi|moin|guten tag|sehr geehrte[rs]?|liebe[rs]?|dear|hello))\b[^\n,!:]*",
                  r"\1 [Name]", text)
    # single address lines outside an address block: "Musterstr. 12a" and "12345 Musterstadt"
    # (words separated by spaces only and lines up to 120 characters, otherwise exponential backtracking on "A-a-a-...")
    text = re.sub(r"(?im)^(?=[^\n]{0,120}$)[ \t]*[A-ZÄÖÜ][\wäöüß.-]*(?: [\wäöüß.-]+)*"
                  r" ?(?:stra(?:ss|ß)e|str\.|weg|gasse|platz|allee|ring|damm|ufer|chaussee)[ \t]*\d+[ \t]*[a-z]?[ \t]*$",
                  "[Straße]", text)
    text = re.sub(r"(?m)^[ \t]*(?:D-)?\d{5}[ \t]+[A-ZÄÖÜ][A-Za-zÄÖÜäöüß .()/-]{1,40}$", "[PLZ Ort]", text)
    text = re.sub(r"(?im)^([ \t]*(?:Rechnung|Lieferung|Versand|Ship to|Bill to|Sold to)[ \t]+an)[ \t]*:.*$", r"\1: [entfernt]", text)
    text = re.sub(r"(?im)^([ \t]*(?:Ship to|Bill to|Sold to))[ \t]*:.*$", r"\1: [entfernt]", text)
    # Email: drop the name before the @, keep the domain (the AI recognizes the shop by it)
    # (only anchor at the start of a run, otherwise quadratic on long words without @)
    text = re.sub(r"(?<![\w.+-])[\w.+-]+@([\w-]+\.[\w.-]+)", r"[E-Mail]@\1", text)
    # IBAN of all countries (DE, AT, CH, NL ...), with or without spaces
    text = re.sub(r"\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b", "[IBAN]", text)
    text = re.sub(r"(?:\+\d{2}|\b0)[\d\s/()-]{7,}\d", "[Telefon]", text)
    return text


def _post(url, headers, body, timeout, read=json.load):
    req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json", **headers})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return read(resp)
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        if exc.code in (401, 403):
            raise RuntimeError("API-Schlüssel ungültig oder ohne Berechtigung") from None
        if exc.code == 429:
            raise RuntimeError("Zu viele Anfragen oder Guthaben aufgebraucht (429)") from None
        raise RuntimeError(f"KI-API Fehler {exc.code}: {detail}") from None


def choose_model_call(eo, cfg):
    """Replace eo.call_ollama where the mail leaves the home network; prompt, schema and post-processing stay the same."""
    api = cfg.get("api") or {}
    if api.get("provider") in ("anthropic", "openai"):
        eo.call_ollama = lambda mail_text: call_api(eo, api, mail_text)
    elif cfg.get("redact"):
        ollama = eo.call_ollama
        eo.call_ollama = lambda mail_text: ollama(redact(eo.clean_mail(mail_text)))


def call_api(eo, api, mail_text):
    """Like eo.call_ollama, but via Anthropic or an OpenAI-compatible API.
    Returns the Ollama format: {"message": {"content": "<json>"}}"""
    mail = redact(eo.clean_mail(mail_text))
    url = str(api.get("url") or "").rstrip("/")
    model, key = api.get("model"), api.get("key")
    timeout = int(os.environ.get("TIMEOUT", "300"))
    example = [{"role": "user", "content": "Mail:\n\n" + eo.EXAMPLE_MAIL},
               {"role": "assistant", "content": json.dumps(eo.EXAMPLE_ANSWER, ensure_ascii=False)},
               {"role": "user", "content": "Mail:\n\n" + mail}]
    if api["provider"] == "anthropic":
        r = _post(f"{url}/v1/messages", {"x-api-key": key, "anthropic-version": ANTHROPIC_VERSION}, {
            "model": model, "max_tokens": eo.NUM_PREDICT, "temperature": 0, "system": eo.SYSTEM_PROMPT,
            "messages": example,
            "tools": [{"name": "bestellung", "description": "Die aus der Mail gelesene Bestellung.",
                       "input_schema": eo.SCHEMA}],
            "tool_choice": {"type": "tool", "name": "bestellung"},
        }, timeout, eo.read_answer)
        eo.check_finished(r.get("stop_reason"))
        use = next((b for b in r.get("content", []) if b.get("type") == "tool_use"), None)
        if not use:
            raise RuntimeError("KI hat keine Bestellung geliefert")
        content = json.dumps(use["input"], ensure_ascii=False)
        usage = r.get("usage") or {}
        return {"message": {"content": content}, "prompt_eval_count": usage.get("input_tokens"),
                "eval_count": usage.get("output_tokens")}
    system = (eo.SYSTEM_PROMPT + "\n\nAntworte ausschliesslich mit einem JSON-Objekt nach diesem Schema:\n"
              + json.dumps(eo.SCHEMA, ensure_ascii=False))
    r = _post(f"{url}/chat/completions", {"Authorization": f"Bearer {key}"}, {
        "model": model, "temperature": 0, "max_tokens": eo.NUM_PREDICT,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": system}] + example,
    }, timeout, eo.read_answer)
    choice = (r.get("choices") or [{}])[0]
    eo.check_finished(choice.get("finish_reason"))
    content = (choice.get("message") or {}).get("content")
    usage = r.get("usage") or {}
    return {"message": {"content": content}, "prompt_eval_count": usage.get("prompt_tokens"),
            "eval_count": usage.get("completion_tokens")}


def main():
    try:
        sys.stdin.reconfigure(encoding="utf-8")
        sys.stdout.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    cfg = json.loads(sys.stdin.read() or "{}")
    text = cfg.get("text") or ""
    if cfg.get("url"):
        os.environ["OLLAMA_URL"] = str(cfg["url"])
    if cfg.get("model"):
        os.environ["MODEL"] = str(cfg["model"])
    if cfg.get("threads") is not None:
        os.environ["NUM_THREAD"] = str(int(cfg["threads"]))
    if cfg.get("timeout"):
        os.environ["TIMEOUT"] = str(int(cfg["timeout"]))
    os.environ.pop("FORCE_LLM", None)
    if cfg.get("force_llm"):
        os.environ["FORCE_LLM"] = "1"

    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import extract_order as eo  # noqa: E402  (import only after the environment is set)
    import parsers  # noqa: E402

    choose_model_call(eo, cfg)

    start = time.time()
    if cfg.get("mode") == "parse":
        orders, source = parsers.parse_known_shop(eo.clean_mail(text, limit=None))
        if orders:
            for o in orders:
                eo.postprocess(o)
                o["_warnings"] = eo.sanity_warnings(o)
        out = {"ok": True, "source": source if orders else None, "orders": orders or [],
               "stats": {"seconds": round(time.time() - start, 3)}}
    else:
        result, resp = eo.extract(text)
        stats = {"seconds": round(time.time() - start, 1)}
        if resp:
            for k in ("prompt_eval_count", "prompt_eval_duration", "eval_count", "eval_duration",
                      "load_duration", "total_duration"):
                if resp.get(k) is not None:
                    stats[k] = resp[k]
        out = {"ok": True, "source": result.get("source"), "orders": result.get("orders") or [],
               "stats": stats}
    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # network, timeout, broken JSON from the model ...
        msg = f"{type(exc).__name__}: {exc}"
        print(json.dumps({"ok": False, "error": msg}, ensure_ascii=False))
        sys.exit(0)
