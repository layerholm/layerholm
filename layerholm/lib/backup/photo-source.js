// Where photos and clips really are: the running complete backup or the media package (lib/backup/backup.js). The question before a
// restore, the notice after it and the backup overview name that source instead of pointing to a media package that may be old or empty.
import { TZ } from '../util/util.js';

/** A media package older than this many days is no longer current (a new one is due weekly) */
const MEDIA_CURRENT_DAYS = 7;
const DAY_MS = 86400000;

/** Sentence when the state of the old installation is not known (restore on a new computer, NAS, upload) */
export const PHOTOS_UNKNOWN = 'Fotos und Clips findest du in der Komplettsicherung oder in einem Medienpaket, falls es eines davon gibt.';

/** 25.12.2026 from an ISO time or day. @param {string} value @returns {string} */
const dayText = (value) => new Date(value).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ });

/**
 * @typedef {object} PhotoState
 * @property {string|null} completeAt last success of a running complete backup (on and not failing for weeks)
 * @property {boolean} completeOn the complete backup is switched on and not failing for weeks
 * @property {{ date: string, photos?: number, clips?: number } | null} media latest media package that is still there
 */

/**
 * What the complete backup and the media package hold.
 * @param {{ plan: { enabled: boolean }, status: Record<string, any>, broken: boolean, media: PhotoState['media'] }} of
 * @returns {PhotoState}
 */
export function photoState({ plan, status, broken, media }) {
  const completeOn = plan.enabled && !broken;
  return { completeOn, completeAt: completeOn && status.ok_at ? status.ok_at : null, media };
}

/** Is the package known to hold no photo and no clip? (packages built before the counts were stored: not known) @param {PhotoState['media']} media */
const holdsNothing = (media) => !!media && media.photos === 0 && media.clips === 0;

/** The sentence about photos and clips. @param {PhotoState} state @returns {string} */
export function photoSentence({ completeAt, media }) {
  if (completeAt) return `Fotos und Clips liegen in der Komplettsicherung vom ${dayText(completeAt)} auf dem NAS.`;
  if (!media) return 'Es gibt noch keine Sicherung mit Fotos und Clips.';
  if (holdsNothing(media)) return `Es gibt keine Sicherung mit Fotos und Clips: Das Medienpaket vom ${dayText(media.date)} enthält keine.`;
  const content = media.photos === undefined ? '' : ` (Fotos: ${media.photos}, Clips: ${media.clips})`;
  return `Fotos und Clips liegen im Medienpaket vom ${dayText(media.date)}${content}. Spiel es bei Bedarf danach zurück.`;
}

/**
 * How the overview shows the media package: replaced by the complete backup, empty, old or current.
 * @param {PhotoState} state
 * @param {string} today YYYY-MM-DD
 * @returns {'replaced'|'empty'|'old'|'current'|'none'}
 */
export function mediaState({ completeAt, media }, today) {
  if (!media) return 'none';
  if (completeAt) return 'replaced';
  if (holdsNothing(media)) return 'empty';
  return (Date.parse(today) - Date.parse(media.date)) / DAY_MS > MEDIA_CURRENT_DAYS ? 'old' : 'current';
}

/**
 * What the app shows about photos and clips: the sentence for restoring and the fields of the backup overview.
 * @param {{ plan: () => { enabled: boolean }, status: () => Record<string, any>, broken: () => boolean, media: () => Record<string, any> | null,
 *   today: () => string, completeDays: () => Promise<string[]|null> }} of completeDays: days (YYYY-MM-DD) of the complete backups on the NAS, null: cannot be told
 * @returns {{ photoNote: () => string, photoNoteChecked: () => Promise<string>, photoOverview: () => Record<string, any> }}
 */
export function photoViews({ plan, status, broken, media, today, completeDays }) {
  /** What the complete backup and the media package hold right now. @returns {PhotoState} */
  const state = () => photoState({ plan: plan(), status: status(), broken: broken(), media: /** @type {PhotoState['media']} */ (media()) });
  /** The sentence that says where photos and clips are. @returns {string} */
  const photoNote = () => photoSentence(state());
  /**
   * The sentence before a restore, after looking at what is really on the NAS: a complete backup made with the schedule off counts, one that is gone
   * does not. An unreachable NAS leaves the stored state.
   * @returns {Promise<string>}
   */
  const photoNoteChecked = async () => {
    const days = await completeDays().catch(() => null); // NAS unreachable: the stored state answers, a restore must not fail on this
    if (!days) return photoNote();
    const newest = days.sort().at(-1);
    return photoSentence({ completeOn: !!newest, completeAt: newest || null, media: state().media });
  };
  /** Fields of the backup overview: the media package with its state, what the complete backup covers. @returns {Record<string, any>} */
  const photoOverview = () => {
    const info = media(), now = state();
    return { media: info && { ...info, state: mediaState(now, today()) }, complete_covers: !!now.completeAt, complete_on: now.completeOn,
      photo_note: photoSentence(now) };
  };
  return { photoNote, photoNoteChecked, photoOverview };
}
