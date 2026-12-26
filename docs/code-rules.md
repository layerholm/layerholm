# Layerholm – Code Rules

What is here: the rules for code, comments, tests and texts that `tools/code-check.mjs` and the tests enforce. What is elsewhere: why principles were chosen in [decisions.md](decisions.md), terms in [glossary.md](glossary.md), check commands in [tests-and-checks.md](tests-and-checks.md).

---

## 7. Code rules

Rules of the owner; `tools/code-check.mjs` checks the measurable ones:

- Functions have at most **25 lines** and at most **2 levels** of control structures (`if/for/while/switch/try/else/do`,
  function body = level 0). **Factories** may be longer, but at most **300 lines**. A factory is a function named `create[A-Z]…`
  **and** its body consists almost only of inner functions and constants (at most 3 own control structures outside
  inner functions, `MAX_FACTORY_FLOW`). When a factory grows too long, split it by subject into two factories (pattern:
  `createDemoRemove` in `lib/core/demo.js`, `createReceiptArchiveSchedule` in `lib/billing/receipt-archive.js`).
- **JSDoc** before every named function. Content instead of scaffolding (concept of 1 Dec, stage 2):
  - The **first sentence** says *what* the function does and, where not obvious, *why*; no "Returns X.".
  - `@param`/`@returns` with text only when the text says more than name and type. Without text, description and tags fit on
    **one line**: `/** Load the row of the spool. @param {number} id @returns {DbRow|undefined} */` (in multi-line blocks
    keep one tag per line).
  - **Short helpers** (at most `SHORT_LINES` = 8 lines, not exported) need no description sentence when name
    and types say enough: `/** @param {string} s @returns {boolean} */`. Exported functions and factories always get a sentence.
  - `@throws` with the HTTP status where a function reports errors to the user.
  - Use concrete types where possible (`DbRow`, `Record<string, any>`, types from `lib/core/types.js`/`public/types.js`) instead of
    `{object}`/`{any}`. Lines have at most **180 characters**.
- **Comments:** no line comment above a JSDoc that says the same (the content belongs in the JSDoc);
  section headings (`// ---------- Inventur ----------`) and why-comments stay. **Business rules** (rounding,
  deadlines, tax, limits) always get a why. References to review findings (`A2-705`, `K6-8` …, keys in
  [section 8](glossary.md#8-glossary)) stand in the comment with a short reason, never in texts that users see (`tools/code-check.mjs` counts keys without a reason as "Befund-Schlüssel ohne Grund" (finding key without reason) against the state).
- **File header** (at most about 6 lines): purpose in one sentence · entry point (exported factory/function) and routes ·
  what the file needs and where it is created · "why this way" only when not obvious. Good example:
  `lib/auth/security.js`. Browser files additionally carry the line `// Prefix: …` (read by `tools/global-names.mjs`).
- **Exceptions** only with a reason in `tools/code-exceptions.json`: `{ "file", "function", "rule" (length|depth|factory),`
  `"reason", "remedy" }`. `reason` = why it stays this way, `remedy` = what you would have to do to get rid of it.
- Readability before cleverness: one task per function, guard clauses instead of nested `if`, no bare numbers
  (named constants at the top of the file), comments explain the *why*, no silent `catch {}` without a reason.
- **Language:** Messages and everything users see are German. Code comments and developer docs (`docs/`, `CONTRIBUTING.md`) are English (owner, 15 and 21 Dec 2026). The counter category K counts German comment lines; write new comments in English. Identifiers (functions, classes, variables, files, folders, tables, columns, settings, environment variables, API paths) are English everywhere: in `lib/`, `gateway/`, `shared/`, `tools/`, `tests/` and `public/`. There are no new German identifiers. There are no exceptions for names. Old names that existing data or old installations still know are data in `legacy/` folders (aliases, migration, way back); visible German words (Telegram words, hash routes) are listed in `tools/german-visible.tsv`.
  `tools/german-all.mjs` counts every German name (categories A to K, no keep list). The state per package may only fall, and a new line with a German name turns the chain red. Old names live only in `legacy/` folders; details in [tests-and-checks.md](tests-and-checks.md) (section "German names").
- **Files over 1100 lines:** `tools/code-check.mjs` lists them in `tools/code-state.json` under "lange" (long). Their length may only fall, and a new file over 1100 lines is an error (R22).
- **Amounts and decimals:** `parseAmount` (`lib/util/util.js`) reads "1.234" as 1234 (point = thousands separator when three digits follow) and "0.400" as 0.4; "1,5" and "1.5" are 1.5. Show money with `formatEuro` / `euroText`, which round to cents first.
- **New features** of the app can be switched off under *Einstellungen › Funktionen* (settings › features; [section 5.6](architecture.md#56-feature-switches)).
- **No third-party code**: no npm packages, no copied libraries (the only exception is `public/vendor/jsQR.js`,
  listed in `docs/legal/THIRD-PARTY.md`). Enter new third-party data or images there.
- **Printer adapters** in `lib/printers/adapters/`: readability changes only, no changed behaviour (they are tested on
  real hardware).
- **CSP without inline code:** The page runs with `script-src 'self'; style-src 'self'` (`CSP` in `lib/http/request-security.js`): no
  `onclick=…`, no `<script>` in the HTML, no `style="…"`. Styles go in `style.css`; single computed values as
  `data-css="margin-top:12px"` (or `data-css="--c:#ff0000"`), which `early.js` (`earlyApplyCss`) sets through the CSSOM;
  background images with `data-bg`.

## German names (tools/german-all.mjs)
- **One counter, no keep list.** `node tools/german-all.mjs` counts German names in the categories A identifiers, B keys, C stored values and SQL words, D wire/MCP/Home Assistant/firmware, E routes, F file names, G CSS classes, ids and data attributes, H environment variables and switches, I log fields, J the same inside tests, K German comment lines. The full description is in [tests-and-checks.md](tests-and-checks.md) (section "German names").
- **Allowed places:** `legacy/` folders, alias, rollback and legacy tests with the line `// german-all: allow legacy names (<reason>)`, and `tools/german-visible.tsv` for visible words.
- **Locks:** the state in `tools/german-all-state.json` per package and category may only fall; a line added since the base commit with a German name or comment turns the chain red.
- **Owner map:** `tools/name-owner-map.json` gives every file to one package 1 to 6. Add a rule or an entry for a new file.
- **Legacy files per package:** `aliases-pN`, `names-pN`, `values-pN` in `layerholm/legacy/`, loaded by `layerholm/shared/legacy-files.js`. Version numbers are reserved in `steps.json` (p2 14, p3 15, p4 16, p5 17, p6 18). `NAMES_VERSION` stays a plain number and is at least the highest step in use.
