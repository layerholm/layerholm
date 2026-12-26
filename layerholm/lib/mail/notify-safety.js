// Safety messages (smoke detector, detector outage, emergency stop, dryer that stays on): the kind `safety` cannot be switched off, ignores
// quiet hours, goes to every way that is set up (also with the features for messages, mail or the Telegram group switched off) and carries the
// highest priority. Used by lib/mail/notifications.js and lib/core/interface.js.

/** The kind of the danger messages. */
export const SAFETY_KIND = 'safety';
/** Event name these messages had before they got their own kind: webhooks keep getting it, so that no automation loses an alarm. */
export const SAFETY_EVENT = 'hms';
/** Highest priority of ntfy (scale 1 to 5). */
const TOP_PRIORITY = 5;

/** A danger message: urgent, top priority, marked for mail and webhooks. @param {any} msg @returns {any} */
export const asSafety = (msg) => ({ ...msg, urgent: true, priority: TOP_PRIORITY, safety: true, formerly: SAFETY_EVENT });

/**
 * The channels as they are stored and filled in, without the feature switches.
 * @param {Record<string, any>} settings
 * @returns {{ set_channel: string, set_extra: boolean }}
 */
export function storedWays(settings) {
  const channel = ['ntfy', 'telegram', 'email'].includes(settings.notify_channel) ? settings.notify_channel : 'off';
  return { set_channel: channel, set_extra: settings.notify_email_extra === true && !!settings.smtp_host };
}

/** Settings for one kind: a safety message takes the stored ways. @param {any} config @param {string} [type] @returns {any} */
export const configFor = (config, type) => (type === SAFETY_KIND
  ? { ...config, channel: config.set_channel, email_extra: config.set_extra, safety: true } : config);

/** Has the channel everything it needs to send? @param {any} config @param {Record<string, any>} settings @returns {boolean} */
function channelReady(config, settings) {
  if (config.set_channel === 'ntfy') return !!config.ntfy_topic;
  if (config.set_channel === 'telegram') return !!config.tg_token && !!config.tg_chat;
  return config.set_channel === 'email' && !!settings.smtp_host;
}

/** Is there a webhook that gets messages? @param {any} db @returns {boolean} */
function hasWebhook(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'webhooks'").get()) return false;
  return !!db.prepare('SELECT 1 FROM webhooks WHERE active = 1').get();
}

/**
 * Would a safety message reach anybody?
 * @param {any} db
 * @param {any} config effective settings of the notifications
 * @param {Record<string, any>} settings stored settings
 * @param {boolean} webhooksOn feature "API keys and webhooks"
 * @returns {boolean}
 */
export const safetyReach = (db, config, settings, webhooksOn) => channelReady(config, settings) || (webhooksOn && hasWebhook(db));
