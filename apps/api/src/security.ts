import { randomBytes, scryptSync, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import {
  Algorithm, Version, hash as argon2Hash, hashSync as argon2HashSync,
  verify as argon2Verify, verifySync as argon2VerifySync, parseOptions
} from '@node-rs/argon2';

export const ARGON2_POLICY = Object.freeze({
  algorithm: Algorithm.Argon2id,
  version: Version.V0x13,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32
});
const argonOptions = { ...ARGON2_POLICY };

export function hashPassword(password: string) {
  return argon2HashSync(password, argonOptions);
}
export async function hashPasswordAsync(password: string) {
  return argon2Hash(password, argonOptions);
}
export function isArgon2idHash(stored: string) {
  return typeof stored === 'string' && stored.startsWith('$argon2id$');
}
function legacyScryptParts(stored: string) {
  const match = /^([a-f0-9]{32}):([a-f0-9]{128})$/.exec(stored);
  return match ? { salt: match[1], expected: Buffer.from(match[2], 'hex') } : null;
}
function verifyLegacyScrypt(password: string, stored: string) {
  try {
    const parts = legacyScryptParts(stored);
    if (!parts) return false;
    const actual = scryptSync(password, parts.salt, 64);
    return parts.expected.length === actual.length && timingSafeEqual(actual, parts.expected);
  } catch { return false; }
}
export function verifyPassword(password: string, stored: string) {
  try {
    if (isArgon2idHash(stored)) return argon2VerifySync(stored, password);
    if (stored.startsWith('$argon2')) return false;
    return verifyLegacyScrypt(password, stored);
  } catch { return false; }
}
export async function verifyPasswordAsync(password: string, stored: string) {
  try {
    if (isArgon2idHash(stored)) return await argon2Verify(stored, password);
    if (stored.startsWith('$argon2')) return false;
    const parts = legacyScryptParts(stored);
    if (!parts) return false;
    const actual = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, parts.salt, 64, (error, key) => error ? reject(error) : resolve(key as Buffer));
    });
    return parts.expected.length === actual.length && timingSafeEqual(actual, parts.expected);
  } catch { return false; }
}
export function needsPasswordRehash(stored: string) {
  if (!isArgon2idHash(stored)) return true;
  try {
    const parsed = parseOptions(stored);
    return parsed.algorithm !== ARGON2_POLICY.algorithm ||
      parsed.version !== ARGON2_POLICY.version ||
      parsed.memoryCost !== ARGON2_POLICY.memoryCost ||
      parsed.timeCost !== ARGON2_POLICY.timeCost ||
      parsed.parallelism !== ARGON2_POLICY.parallelism ||
      parsed.outputLen !== ARGON2_POLICY.outputLen ||
      parsed.saltLen < 16;
  } catch { return true; }
}
export const newToken=()=>randomBytes(32).toString('hex');
export const tokenHash=(token:string)=>createHash('sha256').update(token).digest('hex');
export function validEmail(value: unknown): value is string {return typeof value==='string' && value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);}
export function validPassword(value: unknown): value is string {return typeof value==='string' && value.length>=12 && value.length<=128;}
export function slugify(value:string){return value.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100);}
export function safeUrl(value:unknown):boolean {if(value==='')return true;if(typeof value!=='string'||value.length>1000)return false;try {return ['http:','https:'].includes(new URL(value).protocol);}catch{return false;}}
export const TYPES=['projects','blog','skills','experiences'] as const;
export type ContentType=typeof TYPES[number];
export function isType(value:unknown):value is ContentType {return TYPES.includes(value as ContentType);}
export function canAccess(role:string,required:'admin'|'user'){return role===required;}

// Passwords are opaque strings: never trim or normalize on authentication.
export function validLoginPassword(value: unknown): value is string {return typeof value==='string' && value.length>=1 && value.length<=128;}
// Plain HTTP is permitted only on loopback. Production HTTPS always uses Secure.
export function secureCookieFor(origin:string, setting?:string):boolean {
 const u=new URL(origin);
 if(u.origin!==origin || !['http:','https:'].includes(u.protocol))throw new Error('APP_ORIGIN must be an exact HTTP(S) origin without a trailing slash.');
 if(setting!==undefined && setting!=='true' && setting!=='false')throw new Error('COOKIE_SECURE must be true or false.');
 if(u.protocol==='https:')return true;
 if(!['localhost','127.0.0.1','[::1]'].includes(u.hostname))throw new Error('Non-loopback APP_ORIGIN requires HTTPS.');
 if(setting==='true')throw new Error('COOKIE_SECURE=true requires an HTTPS APP_ORIGIN.');
 return false;
}
