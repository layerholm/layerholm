// Made by the server: /gen/password.js (lib/guest-quarantine.js passwordRulesScript), for invitation.js and guest.js.
declare const PASSWORD_FREQUENT: string[];
declare function passwordRead(password: string): string;
declare function passwordHasSequence(password: string): boolean;
declare function passwordRules(password: string, names: string[]): Array<{ key: string, text: string, ok: boolean }>;
