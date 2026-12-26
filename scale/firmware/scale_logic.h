// Layerholm scale: small calculation helpers for layerholm-scale.yaml
// Own code (Layerholm), no third-party library.
#pragma once
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <string>
#include <vector>

namespace scale_logic {

// ── Level 2: lists from the app's answers ──
// Roll from POST /api/scale/recent (at most 8)
struct Roll {
  int id = 0;
  std::string label;
  int color = -1;          // 0xRRGGBB, -1 = none
  std::string url;         // full address for the sticker, empty = unusable
  bool is_new = false;        // new, full roll (app: "new": true)
};
inline std::vector<Roll> &rolls() {
  static std::vector<Roll> r;
  return r;
}
// Roll selection: offsets of the previous pages (for "«"), the directly previous one is on top
inline std::vector<int> &pages() {
  static std::vector<int> s;
  return s;
}
// Paging failed (error, empty page): reset stack and offset to the displayed page
inline void undo_page(int &offset, int shown) {
  auto &s = pages();
  if (offset > shown && !s.empty() && s.back() == shown) s.pop_back();   // was "»"
  else if (offset < shown) s.push_back(offset);                           // was "«"
  offset = shown;
}
// Title of the selection page: the "choose roll" title with only one page, otherwise "page x/y" (shown in German).
// y is estimated (total / 8, rounded up) because the app spreads long names over shorter pages;
// if the estimate is below the actual page, y follows along.
inline std::string page_title(int page, bool has_more, int total) {
  if (page <= 1 && !has_more) return "Rolle wählen";
  int y = total > 0 ? (total + 7) / 8 : 0;
  if (y < page + (has_more ? 1 : 0)) y = page + (has_more ? 1 : 0);
  return "Seite " + std::to_string(page) + "/" + std::to_string(y);
}
// Empty-spool suggestion from tare_options (at most 6)
struct EmptySpool {
  std::string name;
  int grams = 0;
};
inline std::vector<EmptySpool> &empty_spools() {
  static std::vector<EmptySpool> l;
  return l;
}

// Address of the app from secrets (…/api/scale) → root without "/api/scale" (e.g. "https://host")
inline std::string app_root(const std::string &address) {
  static const std::string suffix = "/api/scale";
  std::string a = address;
  while (!a.empty() && a.back() == '/') a.pop_back();
  if (a.size() >= suffix.size() && a.compare(a.size() - suffix.size(), suffix.size(), suffix) == 0)
    a.erase(a.size() - suffix.size());
  return a;
}

// Does s end with suffix?
inline bool ends_with(const std::string &s, const char *suffix) {
  const size_t n = strlen(suffix);
  return s.size() >= n && s.compare(s.size() - n, n, suffix) == 0;
}

// Date "2026-12-08T10:00:00.000Z" → "08.12." (otherwise empty)
inline std::string date_short(const std::string &iso) {
  if (iso.size() < 10 || iso[4] != '-' || iso[7] != '-') return "";
  return iso.substr(8, 2) + "." + iso.substr(5, 2) + ".";
}

// Ring buffer of the last raw values of the HX711 (12 values ≈ 1.8 s at 150 ms spacing).
struct RingBuffer {
  static const int N = 12;
  float w[N];
  int n = 0;
  int pos = 0;

  void push(float x) {
    if (std::isnan(x)) return;
    w[pos] = x;
    pos = (pos + 1) % N;
    if (n < N) n++;
  }
  int count() const { return n; }
  bool full() const { return n == N; }

  // Mean of the last k values (k = 0 → all available)
  float mean(int k = 0) const {
    if (n == 0) return NAN;
    if (k <= 0 || k > n) k = n;
    float s = 0;
    for (int i = 1; i <= k; i++) s += w[(pos - i + N) % N];
    return s / k;
  }
  // Distance largest–smallest value (only meaningful when full)
  float span() const {
    if (n == 0) return INFINITY;
    float lo = w[0], hi = w[0];
    for (int i = 1; i < n; i++) {
      if (w[i] < lo) lo = w[i];
      if (w[i] > hi) hi = w[i];
    }
    return hi - lo;
  }
};

inline RingBuffer &buffer() {
  static RingBuffer p;
  return p;
}

// "1234 g" (integer, small negative values as 0)
inline std::string grams_text(float g) {
  if (std::isnan(g)) return "---";
  if (g < 0 && g > -3) g = 0;
  char b[16];
  snprintf(b, sizeof b, "%ld g", lroundf(g));
  return std::string(b);
}

// Color from the app ("#a1b2c3" or "a1b2c3") → 0xRRGGBB, otherwise -1
inline int color_from_text(const char *c) {
  if (c == nullptr) return -1;
  if (c[0] == '#') c++;
  if (strlen(c) != 6) return -1;
  for (int i = 0; i < 6; i++) {
    char z = c[i];
    bool hex = (z >= '0' && z <= '9') || (z >= 'a' && z <= 'f') || (z >= 'A' && z <= 'F');
    if (!hex) return -1;
  }
  return (int) strtol(c, nullptr, 16);
}

// Light roll color? Then black text on it, otherwise white.
inline bool color_is_light(int rgb) {
  if (rgb < 0) return false;
  int r = (rgb >> 16) & 0xFF, g = (rgb >> 8) & 0xFF, b = rgb & 0xFF;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150;
}

// Check the link from the NFC sticker: only http(s)://…, max. 150 characters, no characters
// that could break the JSON (" \ control characters, spaces). Otherwise empty.
inline std::string link_clean(const std::string &s) {
  if (s.size() > 150) return "";
  if (s.rfind("http://", 0) != 0 && s.rfind("https://", 0) != 0) return "";
  for (char z : s) {
    unsigned char u = (unsigned char) z;
    if (u <= 0x20 || u >= 0x7F || z == '"' || z == '\\') return "";
  }
  return s;
}

// url from scale/recent: full address or path (/R/17) → full, checked address, otherwise empty
inline std::string link_full(const std::string &url, const std::string &root) {
  if (!url.empty() && url[0] == '/') return link_clean(root + url);
  return link_clean(url);
}

// Short name from the sticker link: "…/R/3" → "R/3", "…/S/12" → "S/12", otherwise empty
inline std::string chip_short(const std::string &url) {
  size_t p = url.rfind('/');
  if (p == std::string::npos || p < 2 || url[p - 2] != '/') return "";
  const char k = url[p - 1];
  if (k != 'R' && k != 'S' && k != 'r' && k != 's') return "";
  const std::string nr = url.substr(p + 1);
  if (nr.empty() || nr.size() > 8) return "";
  return std::string(1, (char) toupper(k)) + "/" + nr;
}

// WLAN reception in dBm → 0–4 bars (0 = not connected)
inline int wifi_bars(float dbm, bool connected) {
  if (!connected || std::isnan(dbm)) return 0;
  if (dbm >= -55) return 4;
  if (dbm >= -65) return 3;
  if (dbm >= -75) return 2;
  return 1;
}

// Dim time in seconds → index in the selection list
inline int dim_index(int seconds) {
  if (seconds <= 30) return 0;
  if (seconds <= 60) return 1;
  if (seconds <= 300) return 2;
  return 3;
}

// ── "Weigh with scale" (job from POST /api/scale/pending, field "rest": {"nr": n}) ──
// TESTABLE-BEGIN: test-send-decision.mjs translates this block to JavaScript and runs it.
// Keep it to plain int/bool code (no strings, no std::).

// What the 200 ms loop does once the weight is steady and above the spool threshold
const int STEP_LOOK = 0;     // keep looking for a chip (state 3)
const int STEP_SEND = 1;     // send the measurement now (state 4)
const int STEP_NO_CHIP = 2;  // show the weight and offer "choose roll" (state 6)
const int STEP_KEEP = 3;     // the result stays displayed, nothing to do

// rest_sent_nr when the app answered a measurement with "rest_weigh" before the scale knew the job number
// (chip sent right after placing): the next poll adopts the number it gets, so the same job is not sent twice
const int REST_ANSWERED = -1;
// A job number is trusted only this long after the poll that delivered it (the app may have closed the job since)
const int REST_FRESH_MS = 6000;

// Is a job open that this placement has not answered yet? rest_nr: job number from the app (0 = none or old app),
// rest_sent_nr: job number a measurement of this placement was already sent for (0 = none)
inline bool rest_open(int rest_nr, int rest_sent_nr) {
  return rest_nr > 0 && rest_sent_nr != REST_ANSWERED && rest_nr != rest_sent_nr;
}

// Job number as the decision may use it: 0 if the last poll is too old
inline int rest_nr_fresh(int rest_nr, int age_ms) {
  if (age_ms < 0 || age_ms > REST_FRESH_MS) return 0;
  return rest_nr;
}

// After a poll: number of the job in the app now (0 = none) → what counts as already sent
inline int sent_nr_after_poll(int rest_sent_nr, int nr) {
  if (rest_sent_nr == REST_ANSWERED) return nr;
  return rest_sent_nr;
}

// On sending: an open job counts as answered by this placement
inline int sent_nr_on_send(int rest_sent_nr, int rest_nr) {
  if (rest_open(rest_nr, rest_sent_nr)) return rest_nr;
  return rest_sent_nr;
}

// After the app's answer to a measurement: rest_weigh says the measurement went to a job
inline int sent_nr_after_answer(int rest_sent_nr, bool rest_weigh) {
  if (rest_weigh && rest_sent_nr == 0) return REST_ANSWERED;
  return rest_sent_nr;
}

// Send decision. sent: a measurement of this placement went out · state: current state (5 = answer received)
// picked: roll chosen at the scale · has_url / has_uid: chip read · steady_ms: how long the weight has been steady
inline int next_step(bool sent, int state, bool picked, bool has_url, bool has_uid, int steady_ms, int rest_nr, int rest_sent_nr) {
  const bool job = rest_open(rest_nr, rest_sent_nr);
  if (sent) {
    // A job started after the measurement: send the lying roll once more, for this job
    // (state 6 after a sent measurement: the job had ended, the app did not know the roll)
    if ((state == 5 || state == 6) && job) return STEP_SEND;
    return STEP_KEEP;
  }
  // A chip with link immediately, a foreign chip without link after 2.5 s (the cap sticker may still be read)
  if (picked || has_url || (has_uid && steady_ms > 2500)) return STEP_SEND;
  if (!has_uid && steady_ms > 3000) {
    // Without a chip only for an open job; otherwise the user chooses a roll
    if (job) return STEP_SEND;
    return STEP_NO_CHIP;
  }
  return STEP_LOOK;
}

// State after the app's answer to a measurement: without chip and without a roll chosen at the scale an unknown answer
// (job ended between poll and measurement) goes back to "no chip, choose roll" instead of "chip unknown"
inline int state_after_answer(bool known, bool has_uid, bool picked) {
  if (!known && !has_uid && !picked) return 6;
  return 5;
}

// Which fields the measurement carries (POST /api/scale)
const int BODY_SPOOL_UID_URL = 0;  // grams, spool_id, uid, url
const int BODY_SPOOL_UID = 1;      // grams, spool_id, uid
const int BODY_SPOOL = 2;          // grams, spool_id
const int BODY_GRAMS = 3;          // grams only (job without chip)
const int BODY_UID = 4;            // grams, uid
const int BODY_UID_URL = 5;        // grams, uid, url
inline int body_kind(bool picked, bool has_uid, bool has_url) {
  if (picked && has_uid && has_url) return BODY_SPOOL_UID_URL;
  if (picked && has_uid) return BODY_SPOOL_UID;
  if (picked) return BODY_SPOOL;
  if (!has_uid && !has_url) return BODY_GRAMS;
  if (!has_url) return BODY_UID;
  return BODY_UID_URL;
}

// Ask the app for a job right now? Only with a steady weight in state 5 or 6, every 2.5 s,
// and not while something else runs (busy: calibration, selection page, sticker, a request, touch just now, pause).
// The empty scale (state 1) keeps its own 20 s interval.
const int FAST_POLL_MS = 2500;
inline bool fast_poll_due(int state, bool steady, bool busy, int since_last_ms) {
  if (busy || !steady) return false;
  if (state != 5 && state != 6) return false;
  return since_last_ms >= FAST_POLL_MS;
}
// TESTABLE-END

}  // namespace scale_logic
