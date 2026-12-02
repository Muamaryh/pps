/**
 * Security utilities for Admin Panel Authentication (Sandy Shores LSM PPS)
 * - Cryptographic SHA-256 password hashing (Web Crypto API)
 * - Anti Brute-Force lockout & cooldown management
 */

// Default credentials for LSM PPS Admin Portal
export const DEFAULT_ADMIN_PASSWORD = "@adminpps22h6";
export const DEFAULT_ADMIN_PIN = "114123";
export const DEFAULT_ADMIN_HASH = "2d7cf6e415d67c0f7997c17bd757cd331f2f66e32c75c4f8d7dda6a4657a4b68";
export const DEFAULT_PIN_HASH = "b99066b359329d84e3dc5aa09933ed3cd4dc7359a8d3b6661a590a19bbe42aa2";

// Pure-JS FIPS 180-4 SHA-256 fallback for non-HTTPS LAN origins (e.g. http://192.168.x.x) where crypto.subtle is unavailable
function sha256Fallback(bytes) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  let H0 = 0x6a09e667, H1 = 0xbb67ae85, H2 = 0x3c6ef372, H3 = 0xa54ff53a;
  let H4 = 0x510e527f, H5 = 0x9b05688c, H6 = 0x1f83d9ab, H7 = 0x5be0cd19;

  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = H0, b = H1, c = H2, d = H3, e = H4, f = H5, g = H6, h = H7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H0 = (H0 + a) >>> 0; H1 = (H1 + b) >>> 0; H2 = (H2 + c) >>> 0; H3 = (H3 + d) >>> 0;
    H4 = (H4 + e) >>> 0; H5 = (H5 + f) >>> 0; H6 = (H6 + g) >>> 0; H7 = (H7 + h) >>> 0;
  }

  return [H0, H1, H2, H3, H4, H5, H6, H7]
    .map((h) => h.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Hashes a string using standard browser Web Crypto API (SHA-256),
 * with an automatic pure-JS SHA-256 fallback on non-HTTPS LAN origins.
 * @param {string} text
 * @returns {Promise<string>} Hex-encoded SHA-256 hash
 */
export async function hashPassword(text) {
  if (!text) return "";
  const msgUint8 = new TextEncoder().encode(text.trim());
  if (typeof crypto !== "undefined" && crypto.subtle && typeof crypto.subtle.digest === "function") {
    const hashBuffer = await crypto.subtle.digest("SHA-256", msgUint8);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256Fallback(msgUint8);
}

/**
 * Verifies if input password/PIN matches the stored activation hash or plain text.
 * Default PIN/password fallbacks are ONLY accepted when the stored hash is still the default
 * (once changed by Master, old default codes are completely rejected).
 * @param {string} inputPassword
 * @param {string} storedHashOrPlain
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(inputPassword, storedHashOrPlain) {
  if (!inputPassword || typeof inputPassword !== "string") return false;
  const inputTrimmed = inputPassword.trim();
  const inputHash = await hashPassword(inputTrimmed);
  const inputLowerHash = await hashPassword(inputTrimmed.toLowerCase());

  const trimmedStored =
    storedHashOrPlain && typeof storedHashOrPlain === "string"
      ? storedHashOrPlain.trim()
      : "";

  const isUsingDefaultStored =
    !trimmedStored ||
    trimmedStored.toLowerCase() === DEFAULT_ADMIN_HASH.toLowerCase() ||
    trimmedStored.toLowerCase() === DEFAULT_PIN_HASH.toLowerCase();

  // Only allow default PIN/password pair if Master hasn't changed it from default yet
  if (isUsingDefaultStored) {
    if (
      inputTrimmed === DEFAULT_ADMIN_PIN ||
      inputTrimmed === DEFAULT_ADMIN_PASSWORD ||
      inputTrimmed.toLowerCase() === DEFAULT_ADMIN_PASSWORD.toLowerCase() ||
      inputHash === DEFAULT_PIN_HASH ||
      inputHash === DEFAULT_ADMIN_HASH ||
      inputLowerHash === DEFAULT_ADMIN_HASH
    ) {
      return true;
    }
    return false;
  }

  // Strict match against custom SHA-256 hash stored in Firestore
  if (trimmedStored.length === 64 && /^[0-9a-fA-F]+$/.test(trimmedStored)) {
    if (inputHash.toLowerCase() === trimmedStored.toLowerCase()) return true;
    if (!/^\d+$/.test(inputTrimmed) && inputLowerHash.toLowerCase() === trimmedStored.toLowerCase()) {
      return true;
    }
    return false;
  }

  // Legacy plain text match (only if non-hashed custom string exists)
  return (
    inputTrimmed === trimmedStored ||
    inputTrimmed.toLowerCase() === trimmedStored.toLowerCase()
  );
}

/**
 * Strict SHA-256 verification for personal pengurus account credentials (password or PIN).
 * Does NOT accept master fallback credentials.
 * @param {string} input
 * @param {string} storedHash
 * @returns {Promise<boolean>}
 */
export async function verifyPersonalCredential(input, storedHash) {
  if (!input || typeof input !== "string" || !storedHash || typeof storedHash !== "string") {
    return false;
  }
  const cleanStored = storedHash.trim().toLowerCase();
  if (cleanStored.length !== 64 || !/^[0-9a-f]+$/.test(cleanStored)) {
    return false;
  }
  const trimmed = input.trim();
  if (!trimmed) return false;
  const exactHash = await hashPassword(trimmed);
  if (exactHash.toLowerCase() === cleanStored) return true;
  // Handle mobile auto-capitalization for non-numeric passwords
  if (!/^\d+$/.test(trimmed)) {
    const lowerHash = await hashPassword(trimmed.toLowerCase());
    if (lowerHash.toLowerCase() === cleanStored) return true;
  }
  return false;
}

const LOCKOUT_KEY = "pps_admin_lockout";
export const MAX_ATTEMPTS = 5;
export const LOCKOUT_DURATION_SECONDS = 60;

/**
 * Gets current brute-force lockout status
 */
export function getLockoutState() {
  try {
    const raw = localStorage.getItem(LOCKOUT_KEY);
    if (!raw) return { isLocked: false, remainingSeconds: 0, attempts: 0 };
    const stored = JSON.parse(raw);
    const now = Date.now();

    // If lockout period is currently active
    if (stored.lockoutUntil && stored.lockoutUntil > now) {
      return {
        isLocked: true,
        remainingSeconds: Math.max(1, Math.ceil((stored.lockoutUntil - now) / 1000)),
        attempts: stored.attempts || MAX_ATTEMPTS,
      };
    }

    // If lockout expired, clear lockout
    if (stored.lockoutUntil && stored.lockoutUntil <= now) {
      localStorage.removeItem(LOCKOUT_KEY);
      return { isLocked: false, remainingSeconds: 0, attempts: 0 };
    }

    // If last attempt was more than 15 minutes ago, auto-reset attempts to 0
    if (stored.lastAttemptAt && now - stored.lastAttemptAt > 15 * 60 * 1000) {
      localStorage.removeItem(LOCKOUT_KEY);
      return { isLocked: false, remainingSeconds: 0, attempts: 0 };
    }

    return {
      isLocked: false,
      remainingSeconds: 0,
      attempts: stored.attempts || 0,
    };
  } catch {
    return { isLocked: false, remainingSeconds: 0, attempts: 0 };
  }
}

/**
 * Records a failed login attempt and triggers lockout if max attempts exceeded
 */
export function recordFailedAttempt() {
  try {
    const raw = localStorage.getItem(LOCKOUT_KEY);
    const stored = raw ? JSON.parse(raw) : {};
    const now = Date.now();

    // Reset attempts if previous attempt was more than 15 mins ago
    let attempts = stored.attempts || 0;
    if (stored.lastAttemptAt && now - stored.lastAttemptAt > 15 * 60 * 1000) {
      attempts = 0;
    }
    const newAttempts = attempts + 1;

    if (newAttempts >= MAX_ATTEMPTS) {
      const lockoutUntil = now + LOCKOUT_DURATION_SECONDS * 1000;
      localStorage.setItem(
        LOCKOUT_KEY,
        JSON.stringify({ attempts: newAttempts, lockoutUntil, lastAttemptAt: now })
      );
      return { isLocked: true, remainingSeconds: LOCKOUT_DURATION_SECONDS, attempts: newAttempts };
    }

    localStorage.setItem(
      LOCKOUT_KEY,
      JSON.stringify({ attempts: newAttempts, lockoutUntil: null, lastAttemptAt: now })
    );
    return { isLocked: false, remainingSeconds: 0, attempts: newAttempts };
  } catch {
    return { isLocked: false, remainingSeconds: 0, attempts: 1 };
  }
}

/**
 * Resets brute-force state upon successful login
 */
export function resetLockoutState() {
  try {
    localStorage.removeItem(LOCKOUT_KEY);
  } catch {}
}
