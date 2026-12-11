import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

export const DEFAULT_SCRYPT_PARAMS: ScryptParams = {
  N: 16384,
  r: 8,
  p: 1,
};

const KEY_LENGTH = 64;

// Precomputed dummy scrypt hash used to equalize login timing when a user does not exist or is inactive.
const DUMMY_SALT = "00112233445566778899aabbccddeeff";
const DUMMY_DERIVED = "00".repeat(KEY_LENGTH);
const DUMMY_SCRYPT_HASH = `scrypt$N=${DEFAULT_SCRYPT_PARAMS.N},r=${DEFAULT_SCRYPT_PARAMS.r},p=${DEFAULT_SCRYPT_PARAMS.p}$${DUMMY_SALT}$${DUMMY_DERIVED}`;

function deriveScryptKey(
  plain: string,
  salt: string,
  keyLen: number,
  params: ScryptParams
): Promise<Buffer> {
  const maxmem = Math.max(64 * 1024 * 1024, 128 * params.N * params.r * 2);
  return new Promise((resolve, reject) => {
    scryptCallback(
      plain,
      salt,
      keyLen,
      { N: params.N, r: params.r, p: params.p, maxmem },
      (err, derivedKey) => {
        if (err) reject(err);
        else resolve(derivedKey as Buffer);
      }
    );
  });
}

function parseParamsSegment(segment: string): ScryptParams | null {
  const match = /^N=(\d+),r=(\d+),p=(\d+)$/.exec(segment);
  if (!match) return null;
  const N = Number(match[1]);
  const r = Number(match[2]);
  const p = Number(match[3]);
  if (!Number.isInteger(N) || N < 1024 || (N & (N - 1)) !== 0) return null;
  if (!Number.isInteger(r) || r < 1 || r > 64) return null;
  if (!Number.isInteger(p) || p < 1 || p > 16) return null;
  return { N, r, p };
}

export async function hashPassword(
  plain: string,
  params: ScryptParams = DEFAULT_SCRYPT_PARAMS
): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await deriveScryptKey(plain, salt, KEY_LENGTH, params);
  return `scrypt$N=${params.N},r=${params.r},p=${params.p}$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  let params: ScryptParams;
  let salt: string;
  let hexHash: string;

  if (parts.length === 4 && parts[0] === "scrypt") {
    const parsedParams = parseParamsSegment(parts[1]);
    if (!parsedParams) return false;
    params = parsedParams;
    salt = parts[2];
    hexHash = parts[3];
  } else if (parts.length === 3 && parts[0] === "scrypt") {
    // Backwards-compatible fallback for legacy hashes without explicit params
    params = DEFAULT_SCRYPT_PARAMS;
    salt = parts[1];
    hexHash = parts[2];
  } else {
    return false;
  }

  if (!salt || !hexHash || hexHash.length % 2 !== 0) return false;

  const expected = Buffer.from(hexHash, "hex");
  if (expected.length === 0) return false;

  const derived = await deriveScryptKey(plain, salt, expected.length, params);
  if (derived.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(derived, expected);
}

/**
 * Runs a full scrypt derivation against a dummy hash so non-existent/inactive
 * account logins do not leak user existence via timing side channels.
 */
export async function verifyPasswordDummy(plain: string): Promise<boolean> {
  await verifyPassword(plain, DUMMY_SCRYPT_HASH);
  return false;
}
