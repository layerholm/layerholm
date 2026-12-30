# Review changelog: who checked what and when

What is here: which review runs took place, what they found and what changed because of them. What is elsewhere: changes for users in [layerholm/CHANGELOG.md](../layerholm/CHANGELOG.md).

This log shows how Layerholm was checked. All the code was written with the help of AI (Claude by Anthropic).
Human review: the owner, by testing on real printers and by reading the reports. The AI review runs do not replace an
independent security review by experts. The full reports are not in the repository (private folder of the owner).

The details of the review runs come from the owner's review log and are summarised here, not measured again.
Findings count as critical/high/medium/low, rated by the reviewing side.

## Review runs with AI review agents

Roles: attacker ("deep"), domain tester, junior (readability of the code), operations, compliance, designer/art director, lay user.
Every reviewing side worked without knowing the bugs of the earlier runs. Fixed findings were checked again in a later run.

| Date | Run | Scope | New findings c/h/m/l |
|---|---|---|---|
| 27.11.2026 | Run 1 | attacker, domain tester, junior (operations aborted) | 0/0/14/31 |
| 27.11.2026 | Run 2 | attacker, domain tester, junior, operations | 0/0/7/28 |
| 28.11.2026 | Run 3 | plus compliance, designer | 0/2/11/33 |
| 28.11.2026 | Run 4, re-check, counter test | the same roles | 0/1/10/32, then 0/0/0/5 and 0/0/2/9 |
| 29.11.2026 | attacker "deep" alone | counter test of the fixes | 0/0/1/2 |
| 30.11.2026 | Runs 5 and 6 | whole app, with lay users (phone and PC) | see the owner's review log |
| 01.12.2026 | Runs 7 and 8 | focus on security and clean code, fresh agents | see the owner's review log |
| 02.12.2026 | Run 9 | three passes, whole app | see the owner's review log |
| 03.12.2026 | Run 9, pass 4 | print wishes | see the owner's review log |
| 07.–08.12.2026 | Run 10, passes 1 to 3 | whole app and guest gateway; the attacker from outside on the gateway did not run in passes 2 and 3 | passes 1 and 2 see the owner's review log; pass 3 0/1/5/~20 |
| 09.–10.12.2026 | Run 11, passes 1 to 3 and a re-check | whole app and guest gateway; ten agents, then four fresh ones per pass | 0/3/~42/~45, then 0/1/8/20 and 0/3/7/21; re-check 0/0/0/5 |
| 15.–16.12.2026 | Run 12, passes 1 to 3 and three re-checks of operations | after the switch to English names: upgrade of old installations, way back, old paths; nine fresh agents per pass | 0/6/21/53, then 0/1/13/38 and 0/3/17/53; re-checks 0/1/1/0, 0/0/1/0, 0/1/1/1 |
| 23.–24.12.2026 | Run 13, two passes | before the public beta; the attacker role did not finish and was replaced by a review that only reads the code | see the owner's review log; code reading 1 high, 1 medium, ~9 low |
| 24.12.2026 | Runs 14 and 15 | whole app, installers, guest gateway, invoices | together about 2/9/42/68 |
| 25.12.2026 | Run 16 | whole app | 0/4/21/36 |
| 25.12.2026 | Run 17 | whole app | 0/3/18/42 |
| 25.12.2026 | Run 18 | whole app | 0/4/~24/~55 |
| 26.12.2026 | Run 19 | whole app | 0/4/~28/~41 |
| 26.12.2026 | Run 20 (last one before the beta) | targeted at the fixes of run 19 | 0/3 high, a few medium, the small ones went to a list for after the beta |
| 26.12.2026 | Security reading of all changes since 24.12. | four agents that only read the code | 7 findings to fix before the beta, 6 small ones for after it |
| 28.–29.12.2026 | Run 21 | whole app before v2026.12.29: security (code reading), money, printing, privacy, operations, junior developer, design, layperson | see the owner's review log |
| 29.12.2026 | Runs 22 to 24 | whole app again, with fresh agents each time; also documentation, gaps in the tests, needless code and a large workshop with many printers and rolls | see the owner's review log |
| 29.12.2026 | Run 25 (reduced) | three agents: everything new since run 24, a layperson in a large workshop, upgrade from v2026.12.27-2 on Linux, Docker and Home Assistant | 0/2/8/11 |

The owner keeps a separate list of risks that were accepted on purpose (for example: supply chain in `install.sh` and `Dockerfile` without a
checksum, some long files, data sources without a fixed version).
State of 30.12.2026:

- **Run 11:** pass 3 was not clean (3 high). All findings were fixed afterwards; a targeted re-check by one fresh agent found nothing high or medium, and its five low findings were fixed too.
- **Run 12:** no full pass was free of high findings. After pass 3 the owner chose targeted re-checks instead of a fourth pass. All high and medium findings were fixed; the fix for the last high one (Windows setup did not compile) had no independent re-run at that time. 12 points stayed open and the installation matrix was not run.
- **Runs 13 to 20:** every run found new high findings, the last one three. All of them were fixed, each with a test that is red without the fix.
  The owner then ended the review runs for the first beta. The fixes of run 20 and of the security reading had no independent re-run.
- **Runs 21 to 25:** run 25 found nothing critical and two high points: a search that also showed other shelves and a wrong count of the spools left. All clear findings are fixed. The owner decides on questions of style.
  No fresh agent has looked at the fixes of run 25. The automatic tests have checked them.
- **Attacks were not tried out** in these runs: the attacker role did not finish, the security review reads the code only.
- **Not checked:** the error cases of `proxmox-install.sh` (taken container number, invalid name, missing package), a gateway of a much older version,
  real printers from other makers, several days of continuous operation.
- **Checked on real systems:** Windows setup in a virtual machine, Linux in a container, the Home Assistant add-on in a test system, 36 invented e-invoices with the official KoSIT validator (all accepted).

The AI review runs do not replace an independent security review. The guest gateway is checked against stand-ins, test processes and test machines. It has run on the internet behind Caddy (see [SECURITY.md](../SECURITY.md)), with real guests writing messages and adding links. Photos and files from real guests and other reverse proxies are untested.

## Automatic checks (with every change)

| Check | Call | What it secures |
|---|---|---|
| Code rules | `node tools/code-check.mjs` | function length, nesting, JSDoc, line length; the state of legacy items may not rise |
| Type check | `node tools/type-check.mjs` | JSDoc types (TypeScript only as a tool); the state may not rise |
| Global names | `node tools/global-names.mjs --check` | no duplicate or wrongly named names in the browser code |
| Feature switches | `node tools/check-features.mjs` | every queried feature is listed in `lib/core/features.js` |
| German names | `node tools/german-all.mjs` | no German name under the surface; the state may only fall; a new line with a German name turns the chain red |
| Unit tests | `node --test tests/unit/` | single building blocks |
| Full run | `node tests/all.mjs` | tests against a real server start with fake printers (no real devices) |
| Interface | Edge at 375 and 1280 px | layout and horizontal scrolling |

## Entries

Newest first. Every entry says who checked and with what. Whoever made or checked the change writes new entries.

### 26.12.2026: security reading before the beta (sec21)

Made and checked by an AI session (Claude Opus 5.6, readers Claude Sonnet 5.6). Not yet checked by a human.

- "Rückgängig" and the goods receipt check every value from the request against its column; dates on the page never hold markup (`tests/unit/stored-value.test.mjs`).
- "Nur ansehen" and read keys no longer get purchase amounts of small parts, repairs and maintenance; the Telegram group route tells secrets only to the admin (`tests/unit/view-purchase-amounts.test.mjs`).
- The Spoolman import skips column names such as `__proto__` (`tests/unit/spoolman-export.test.mjs`).
- Removing the Windows script version leaves number folders alone in a library folder with a name of the user (`tests/unit/uninstall-keeps-foreign.test.mjs`).

### 24.12.2026: run 13, developer newcomer (j13)

Made and checked by an AI session (Claude Sonnet 5.6). Not yet checked by a human. Nothing changes for users.

- The guest gateway has a way to database steps after schema 6, with a way back. Both databases have a test that compares an upgraded one with a new one.
- The print costs and every sum over them have tests with values worked out by hand; 38 deliberate falsifications turned them red.
- The developer docs name what the code has; `tools/doc-names.mjs` checks identifiers, routes and command options.
- Names taken over word by word were renamed; a spool with weight 0 now counts as 1000 g in the evaluation by material, like everywhere else.

### 07.12.2026: item H, security and product liability (before a release)

Made and checked by an AI session (Claude Sonnet 5.5). Not yet checked by a human.

- **Printer control:** All controlling functions are off by default (new: `Datei direkt an Klipper, OctoPrint, PrusaLink senden`
  (send file straight to Klipper, OctoPrint, PrusaLink) used to be on). When you switch it on, the app asks with a warning. For every control command the
  server demands an explicit confirmation (`confirm`). Every command, also a rejected one, is in the event log. Temperature limits
  and "no command without a connection" are secured by tests. Test and counterproof: `tests/unit/control-security.test.mjs`,
  `tests/hueforge-import-control-test.mjs`. Counterproof: with the old state of `layerholm/`, 4 of 7 new unit tests and 3 checks in the full test were red.
- **Secret search** in the working state (878 files) and in the whole history (437 commits): patterns for access keys (AWS, GitHub,
  Slack, Telegram, OpenAI style), private keys, JWT, assignments of passwords and tokens, addresses in the home network, e-mail addresses.
  Result: **no real credentials**. Hits: two private test keys (`tests/data/tls/k.pem`, `k2.pem`, generated by us for
  tests, name `schein-mailserver-nur-fuer-tests`, "fake mail server for tests only"); addresses from the range 192.168.x.x only as example values in help texts.
- **Licence inventory:** `docs/legal/LIZENZEN.md` (new). Finding: one embedded third-party program (jsQR). Not in `DRITTANBIETER.md`: the
  TigerTag database (licence not checked).
- **Documents:** `DISCLAIMER.md`, a section in `README.md`, a note in the help of the app, `SECURITY.md` extended, issue template
  "printer problem", button "printer problem" in the help. An internal note sums up the legal situation with questions
  for a qualified person (no legal advice).

### 03.12.2026: run 9 and code clean-up

Review agents as above, then a big clean-up (code merged, files split). See `layerholm/CHANGELOG.md`.

### 28.11.2026: first version for testers

Runs 1 to 4 and counter tests (see the table). Tests on real printers by the owner according to the README (not re-checked by me).
