'use strict';
const crypto = require('node:crypto');
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
/** Random id such as tsk_4k2m9x0qv7c1b3ht (80 bits). */
const newId = (prefix) => `${prefix}_${Array.from(crypto.randomBytes(16), (b) => ALPHABET[b & 31]).join('')}`;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** Easy to read out loud, hard to guess: about 79 bits. */
const temporaryPassword = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRTUVWXY34679';
  const pick = () => chars[crypto.randomInt(chars.length)];
  return Array.from({ length: 14 }, (_, i) => (i === 4 || i === 9 ? '-' : '') + pick()).join('');
};
module.exports = { newId, sha256, temporaryPassword };
