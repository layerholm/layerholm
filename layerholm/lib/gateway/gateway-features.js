// Reporting the features to the gateway (M8): the gateway does not know the app's switches itself. It gets "abholung" and "katalog" with the command features_set,
// shows appointment, hint and photo only with "abholung", takes the workshop catalog (otherwise the default) only with "katalog"
// and new wishes only with "wuensche"; the guest form offers a wish date only with "dates" and more than one color only with "multicolor". When pickup is switched off,
// the gateway cleans up hint, appointment and photos itself; when it is switched on, the app sends all wishes and photos once more.
// Entry: createFeaturesSend({ db, client, pickupOn, catalogOn }) → { dispatch, forget }.

/**
 * Report features to the gateway when they changed (or the gateway is new).
 * @param {{ db: import('../core/types.js').Db, client: () => any, pickupOn: () => boolean, catalogOn: () => boolean, wishesOn?: () => boolean, imagesOn?: () => boolean,
 *   datesOn?: () => boolean, multicolorOn?: () => boolean, log?: (m: string) => void }} deps
 * @returns {{ dispatch: () => Promise<boolean>, forget: () => void }}
 */
export function createFeaturesSend({ db, client, pickupOn: pickupAn, catalogOn: catalogAn, wishesOn: wishesAn = () => true, imagesOn: imagesAn, datesOn, multicolorOn, log }) {
  /** @type {string|null} */
  let state = null;
  /** Transfer all wishes and photos again on the next send. */
  const newSend = () => {
    db.prepare('UPDATE wishes SET gateway_sent = NULL WHERE gateway_ref IS NOT NULL').run();
    db.prepare('UPDATE wishes SET finished_photo_sent = NULL WHERE finished_photo IS NOT NULL').run();
  };
  return {
    /** Reports the state of the switches; true if something was sent. */
    async dispatch() {
      const f = { pickup: Boolean(pickupAn()), catalog: Boolean(catalogAn()), wishes: Boolean(wishesAn()), ...(imagesAn ? { guest_images: Boolean(imagesAn()) } : {}),
        ...(datesOn ? { dates: Boolean(datesOn()) } : {}), ...(multicolorOn ? { multicolor: Boolean(multicolorOn()) } : {}) };
      const text = JSON.stringify(f);
      if (text === state) return false;
      try { await client().runCommand('features_set', f); } catch (err) {
        if (/** @type {any} */ (err).status !== 400) throw err;
        log?.(`Gast-Zugang: Funktionen abgelehnt (${/** @type {Error} */ (err).message}). Sie werden erst nach einer Änderung neu gemeldet`);
      }
      if (f.pickup || state !== null) newSend();
      state = text;
      return true;
    },
    /** The gateway was rebuilt: report again next time. */
    forget() { state = null; },
  };
}
