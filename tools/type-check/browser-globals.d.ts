// Declarations for the type check of the browser scripts (tsconfig.browser.json): types only, never delivered.
// Only what the scripts get from outside (foreign code, browser interfaces that TypeScript's lib.dom
// does not know yet) or deliberately share via window stands here. Everything else belongs as JSDoc in the scripts themselves.

// --- public/vendor/jsQR.js (foreign code, Apache-2.0): loaded on demand by scanLoadJsQr() in scan.js and
// then sets window.jsQR. Only the part used here: jsQR(data, width, height, options) → hit or null.
interface JsQrCode { data: string }
interface JsQrOptions { inversionAttempts?: 'dontInvert' | 'onlyInvert' | 'attemptBoth' | 'invertFirst' }
type JsQr = (data: Uint8ClampedArray, width: number, height: number, options?: JsQrOptions) => JsQrCode | null;

// --- BarcodeDetector (Shape Detection API, only Chrome/Edge, not in lib.dom)
interface BarcodeDetectorResult { rawValue: string; format?: string }
interface BarcodeDetectorInstance { detect(image: ImageBitmapSource): Promise<BarcodeDetectorResult[]> }
interface BarcodeDetectorClass {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
  getSupportedFormats(): Promise<string[]>;
}

interface Window {
  /** only set after scanLoadJsQr() */
  jsQR?: JsQr;
  /** only in browsers with the Shape Detection API (check 'BarcodeDetector' in window) */
  BarcodeDetector?: BarcodeDetectorClass;
}

// --- Web NFC (only Chrome on Android, not in lib.dom). Only the parts used.
interface NDEFRecord {
  readonly recordType: string;
  readonly mediaType?: string;
  readonly encoding?: string;
  readonly data?: DataView;
}
interface NDEFMessage { readonly records: ReadonlyArray<NDEFRecord> }
interface NDEFRecordInit { recordType: string; mediaType?: string; data?: string | BufferSource }
interface NDEFMessageInit { records: NDEFRecordInit[] }
interface NDEFReadingEvent extends Event { readonly serialNumber: string; readonly message: NDEFMessage }
interface NDEFReaderEventMap { reading: NDEFReadingEvent; readingerror: Event }
interface NDEFReader extends EventTarget {
  scan(options?: { signal?: AbortSignal }): Promise<void>;
  write(message: string | NDEFMessageInit, options?: { overwrite?: boolean; signal?: AbortSignal }): Promise<void>;
  addEventListener<K extends keyof NDEFReaderEventMap>(type: K, listener: (ev: NDEFReaderEventMap[K]) => any, options?: boolean | AddEventListenerOptions): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void;
}
/** gen/style.js (made by the server): style new devices start with */
declare var EARLY_SERVER_STYLE: string | undefined;
declare var NDEFReader: { new (): NDEFReader };

// --- Values of the app shared via window
/** early.js sets window.applyDataCss = earlyScan (take over data-css/data-bg, also for print windows in spool-card.js). */
declare var applyDataCss: (root: Node & Partial<ParentNode>) => void;
/** projects.js remembers the last calculated quote, invoice.js takes it over into the invoice. */
declare var lastQuote: { qty: number; piece: number; total: number; vat: number; name: string; who: string; project_id: number } | undefined;
/** mail.js: guard against registering the drag-and-drop defense twice */
declare var __mailDropGuard: boolean | undefined;

// --- /gen/rules.js: made by the server from lib/billing/money-rules.js, lib/inventory/color-rules.js, lib/profiles/profile-name.js, lib/inventory/drying-rules.js
// and lib/util/qr-link.js (the same functions as on the server)
/** Kind (R, S, T, D, F, P) and value of a scanned Layerholm link, null if it is none (lib/util/qr-link.js) */
declare function parseQrLink(text: unknown): { kind: string, value: string } | null;
/** Weeks until drying again per material [material, weeks] (lib/inventory/drying-rules.js) */
declare const MATERIAL_WEEKS: Array<[string, number]>;
/** Weeks that an open spool of this material may lie without drying; without its own entry fallbackWeeks */
declare function matWeeks(material: unknown, fallbackWeeks: number): number;
declare const withSafetyMargin: (grams: number) => number;
/** perceived color distance: below it "almost the same" */
declare const COLOR_SAME_DISTANCE: number;
/** perceived color distance: below it "the same spool" */
declare const COLOR_SAME_SPOOL_GAP: number;
/** perceived color distance: below it "fits the print", from here "color differs" */
declare const COLOR_PRINT_FITS_DISTANCE: number;
/** perceived color distance: below it "similar" */
declare const COLOR_SIMILAR_DISTANCE: number;
/** Color code "#rrggbb..." as [r, g, b] or null */
declare function colorRgb(hex: unknown): number[] | null;
/** perceived distance of two color codes, null without a valid color */
declare function colorDistanceHex(a: unknown, b: unknown): number | null;
/** German name of a colour code, coarse ('' = no valid code) */
declare function weighHeavierBy(before: number | null | undefined, now: number, full: number): number;
declare const COLOR_FLOW: string[];
declare function colorName(hex: string | null | undefined): string;
declare function colorGroup(hex: unknown, name: unknown): string;
declare function colorFlowRank(hex: unknown, name: unknown): number;
declare function colorNameLike(hex: string | null | undefined, spools: Iterable<{ color?: string | null, color_hex?: string | null }>): string;
/** perceived color distance ("redmean") of two RGB colors */
declare function colorDistancePerceived(a: number[], b: number[]): number;
/** Profile name without the "@Printer ..." suffix (lib/profiles/profile-name.js) */
declare function profileBaseName(name: unknown): string;
/** Selling price from cost and margin in %, unrounded */
declare function sellingPrice(cost: number, margin: number): number;
/** Gross from net and tax rate in %, unrounded */
declare function grossFromNet(net: number, rate: number): number;
declare function roundCent(n: number | string): number;
/** Net from gross and tax rate in %, unrounded (without a rate: unchanged) */
declare function netFromGrossRaw(gross: number, rate: number): number;

// --- /gen/features.js: made by the server from lib/core/features.js (list of all features, loaded before feature-switches.js)
declare const FEATURE_LIST: Array<{ key: string, group?: string, title: string, description?: string, routes?: string[], defaultOn?: boolean,
  usage?: 'personal' | 'friends' | 'selling', usageFree?: boolean, titleSlim?: string, settingsJump?: [string, string], needs?: string[] }>;
/** Usage kinds (lib/core/features.js USAGE_KINDS); the keys are the values of FEATURE_LIST[].usage; must match the typedef in public/feature-switches.js */
declare const USAGE_KINDS: Array<{ key: 'personal' | 'friends' | 'selling', title: string, description: string }>;
/** Capability check, source text from lib/core/features.js: defaults of the switches per usage kind */
declare function usageDefaults(list: typeof FEATURE_LIST, kind: string): Record<string, boolean>;
/** stored usage kind or one derived from the switches */
declare function usageKindOf(list: typeof FEATURE_LIST, stored: unknown, isOn: (key: string) => boolean): 'personal' | 'friends' | 'selling';
/** Keys that deviate from the defaults of the usage kind */
declare function usageDeviations(list: typeof FEATURE_LIST, kind: string, isOn: (key: string) => boolean,
  defaults: (list: typeof FEATURE_LIST, kind: string) => Record<string, boolean>): string[];
