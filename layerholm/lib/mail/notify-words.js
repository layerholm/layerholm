// Phrases of the phone notifications (lib/mail/notifications.js) that point at the buttons under a message.

/** Phrases of a message that point at the buttons under it. Only the own chat has buttons. */
export const BOOK_BY_BUTTON = 'Unten antippen (Rollen wie vorgeschlagen) oder in der App erfassen.';
export const RATE_BY_BUTTON = '(unten oder in der App unter Drucke)';

/** The message text for a place without buttons, such as the Telegram group. @param {string} html @returns {string} */
export const withoutButtonWording = (html) => html.replace(BOOK_BY_BUTTON, 'In der App erfassen.').replace(RATE_BY_BUTTON, '(in der App unter Drucke)');
