// 密码哈希（DEC-034）：scrypt N=16384、r=8、p=1，16 字节盐，64 字节派生值；存库格式 scrypt$N$r$p$salt$hash。
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 } as const;

interface ScryptOptions {
  N: number;
  r: number;
  p: number;
}

/** 异步 scrypt：在 libuv 线程池里计算，不阻塞事件循环（每次约几十毫秒）。 */
const scryptAsync = (password: string, salt: Buffer, keylen: number, opts: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password, salt, keylen, opts, (err, derived) => (err ? reject(err) : resolve(derived))));

export async function hashPassword(password: string, salt: Buffer = randomBytes(16)): Promise<string> {
  const derived = await scryptAsync(password, salt, SCRYPT.keylen, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

/** 哈希格式损坏或参数异常时返回 false，不抛出（损坏的记录等价于密码错误）。 */
export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string];
  const N = Number(n), R = Number(r), P = Number(p);
  if (!Number.isInteger(N) || !Number.isInteger(R) || !Number.isInteger(P) || N < 2 || R < 1 || P < 1) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scryptAsync(password, Buffer.from(saltB64, 'base64'), expected.length, { N, r: R, p: P });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * 手机号不存在时用的替身哈希：与真实校验做等量的 scrypt 计算，使登录耗时不可区分（AC-721）。
 * 它是某个随机口令的哈希，不对应任何账号。
 */
export const DUMMY_HASH = 'scrypt$16384$8$1$uPWvWoo5z2zkLfA3mm9tKA==$Ogt6s+YsmupJhfFHQbAqhpmMW721UUbcUpPDKNJjrpkNduxj5ApAOllFvBI//Pfh86GYJ+zipVQYtJkGvQ7H0A==';
