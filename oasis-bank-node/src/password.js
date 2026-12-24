'use strict';
/* تشفير كلمات المرور بخوارزمية scrypt المدمجة في Node (مع salt عشوائي لكل مستخدم). */
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;

const format = (salt, key) => `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return format(salt, await scrypt(password, salt, KEYLEN, { N, r: R, p: P }));
}

function hashPasswordSync(password) {
  const salt = crypto.randomBytes(16);
  return format(salt, crypto.scryptSync(password, salt, KEYLEN, { N, r: R, p: P }));
}

async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts[0] !== 'scrypt' || parts.length !== 6) return false;
  const [, n, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +r, p: +p });
  return crypto.timingSafeEqual(key, expected);
}

module.exports = { hashPassword, hashPasswordSync, verifyPassword };
