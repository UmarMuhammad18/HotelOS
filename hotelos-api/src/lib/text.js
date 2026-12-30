'use strict';
/** "Fix the TV" to "fix the TV", for use inside a sentence. Leaves names like "TV fault" alone. */
const lowerFirst = (s) => (/^[A-Z]([A-Z]|\b)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
module.exports = { lowerFirst };
