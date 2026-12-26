// Label photo (function "label_photo"): photo of the label of a filament spool → the AI reads manufacturer, material, color,
// weight etc., so you do not have to type everything when adding a spool.
//   POST comfort/label { image: data:image/…;base64,… } → recognized fields + provider
import { llmVision } from '../ai/llm.js';
import { cutText } from '../../shared/cut-text.js';

const LABEL_SCHEMA = { type: 'object', properties: {
  manufacturer: { type: 'string' }, material: { type: 'string' }, color: { type: 'string' }, color_hex: { type: 'string' },
  weight_g: { type: 'number' }, diameter_mm: { type: 'number' }, nozzle_temp: { type: 'string' }, bed_temp: { type: 'string' },
  lot: { type: 'string' }, ean: { type: 'string' } } };
const LABEL_TEXT_FIELDS = ['manufacturer', 'material', 'color', 'nozzle_temp', 'bed_temp', 'lot', 'ean'];
const LOCAL_AI_TIMEOUT_MS = 600000; // local AI on weak hardware needs minutes
const API_AI_TIMEOUT_MS = 120000;
const MAX_ANSWER_TOKENS = 500;
const MAX_TEXT_FIELD = 80;
// plausible values: net weight of a spool in grams, filament diameter in mm – anything else is probably misread
const MIN_WEIGHT_G = 50;
const MAX_WEIGHT_G = 10000;
const MIN_DIAMETER_MM = 1;
const MAX_DIAMETER_MM = 3.5;
const SYSTEM_PROMPT = 'Du liest Etiketten von 3D-Drucker-Filamentrollen. Antworte nur mit dem JSON-Objekt. '
  + 'Felder, die nicht auf dem Etikett stehen, leer lassen – nichts raten.';
const USER_PROMPT = 'Lies das Etikett: Hersteller (Marke), Material (z. B. PLA, PLA+, PETG, ABS, ASA, TPU 95A, PLA Matte, PLA Silk), '
  + 'Farbname wie aufgedruckt, Farbcode als #RRGGBB nur wenn aufgedruckt, Nettogewicht in Gramm (1 kg = 1000), Durchmesser in mm, '
  + 'Düsentemperatur und Betttemperatur wie aufgedruckt (z. B. „190–230 °C“), Chargen-/Lot-/Batch-Nummer, EAN/Strichcode-Nummer.';
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

/**
  * Only take plausible values from the AI answer (text shortened, color code normalized, numbers in a sensible range).
 * @param {string} answerText JSON answer of the AI, possibly wrapped in ```json … ```
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {Record<string, string|number>}
 */
function cleanLabelAnswer(answerText, HttpError) {
  let answer = {};
  try { answer = JSON.parse(String(answerText).replace(/^```(?:json)?\s*|(?<!\s)\s*```$/g, '')); } catch {
    throw new HttpError(502, 'Die KI-Antwort war nicht lesbar. Fotografiere das Etikett gerade und scharf und versuche es noch einmal');
  }
  /** @type {Record<string, string|number>} */
  const clean = {};
  for (const key of LABEL_TEXT_FIELDS) if (typeof answer[key] === 'string' && answer[key].trim()) clean[key] = cutText(answer[key].trim(), MAX_TEXT_FIELD);
  const hex = typeof answer.color_hex === 'string' ? answer.color_hex.trim() : '';
  if (/^#?[0-9a-f]{6}$/i.test(hex)) clean.color_hex = `#${hex.replace('#', '').toLowerCase()}`;
  const weight = Number(answer.weight_g);
  if (weight >= MIN_WEIGHT_G && weight <= MAX_WEIGHT_G) clean.weight_g = Math.round(weight);
  const diameter = Number(answer.diameter_mm);
  if (diameter >= MIN_DIAMETER_MM && diameter <= MAX_DIAMETER_MM) clean.diameter_mm = diameter;
  return clean;
}

/**
 * Have a label photo read.
 * @param {{ HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn, readBody: import('../core/types.js').ReadBodyFn,
 *   featOn: (key: string) => boolean, kiConfig: () => any }} deps
 * @returns {{ handleLabelPhoto: (req: any, res: any) => Promise<void> }}
 */
export function createLabelPhoto({ HttpError, send, readBody, featOn, kiConfig: aiConfig }) {
  // only one request at a time: a local AI needs minutes, API providers cost money
  let busy = false;

  /**
   * Send the image to the AI.
   * @param {any} aiSettings AI settings (provider …)
   * @param {{ mime: string, b64: string }} image
   * @returns {Promise<string>} answer text of the AI
   */
  async function readLabelWithAi(aiSettings, image) {
    busy = true;
    try {
      return await llmVision(aiSettings, { json: true, schema: LABEL_SCHEMA, maxTokens: MAX_ANSWER_TOKENS,
        timeoutMs: aiSettings.provider === 'ollama' ? LOCAL_AI_TIMEOUT_MS : API_AI_TIMEOUT_MS,
        system: SYSTEM_PROMPT, prompt: USER_PROMPT, images: [image] });
    } catch (e) { throw new HttpError(502, e.message); } finally { busy = false; }
  }

  /**
   * POST comfort/label.
   * @param {any} req request
   * @param {any} res response
   * @returns {Promise<void>}
   */
  async function handleLabelPhoto(req, res) {
    if (!featOn('label_photo')) throw new HttpError(403, 'Etikett-Foto ist unter Einstellungen › Funktionen abgeschaltet');
    const body = await readBody(req);
    const dataUrl = String(body.image || '').match(DATA_URL);
    if (!dataUrl) throw new HttpError(400, 'Bild fehlt (JPEG/PNG)');
    if (busy) throw new HttpError(429, 'Die KI liest schon ein Etikett. Warte kurz');
    const aiSettings = aiConfig();
    const answerText = await readLabelWithAi(aiSettings, { mime: dataUrl[1], b64: dataUrl[2] });
    send(res, 200, { ...cleanLabelAnswer(answerText, HttpError), provider: aiSettings.provider });
  }

  return { handleLabelPhoto };
}
