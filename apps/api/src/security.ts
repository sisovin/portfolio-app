import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
export const hashPassword = (password: string) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password,salt,64).toString('hex')}`;
};
export function verifyPassword(password: string, stored: string) {
  try { const [salt,hash] = stored.split(':'); const actual=scryptSync(password,salt,64); const expected=Buffer.from(hash,'hex'); return expected.length===actual.length && timingSafeEqual(expected,actual); } catch { return false; }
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
