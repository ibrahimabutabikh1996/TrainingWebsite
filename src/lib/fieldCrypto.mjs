import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/* Encryption of what the database stores about people.
 *
 * AES-256-GCM under DATA_ENCRYPTION_KEY, which a quantum computer does not
 * break. `@/lib/db` applies it to every query, so the rest of the app reads and
 * writes plain values and never calls this file.
 *
 * Only values no SQL statement reads are encrypted. A trainee's name, phone and
 * plan stay readable because the panel's lists select them inside Postgres.
 *
 * LOSING THE KEY LOSES THE DATA. There is no second copy of it here.
 *
 * Plain JavaScript because `scripts/encrypt-data.mjs` imports it as well.
 */

const PREFIX = "enc:v1:";

/* The intake answers inside `profiles.data`, and the weigh-ins. Never add a key
   that a `data->>'…'` in a raw query reads, nor one that holds file paths. */
const PRIVATE_ANSWERS = new Set([
  "age", "weight", "height", "activity", "residence", "employment",
  "workday_breakfast", "workday_lunch", "workday_dinner",
  "holiday_breakfast", "holiday_lunch", "holiday_dinner",
  "workout_exp", "workout_type_exp", "workout_type_other_desc",
  "workout_commit", "workout_days", "gym_time",
  "sub_goal", "target_weight", "allergies", "fav_foods",
  "coffee_rate", "coffee_type", "meat", "buy_supp",
  "injuries", "meas_arm", "meas_waist", "meas_hips", "meas_leg",
  "supplements_list", "diet_history", "last_diet_fail", "eating_reason",
  "weightLogs",
]);

const reported = new Set();
function reportOnce(message) {
  if (reported.has(message)) return;
  reported.add(message);
  console.error(`[fieldCrypto] ${message}`);
}

/* Null without a usable key: values are then stored as they come, and encrypted
   ones are handed back still encrypted. Saving those back leaves them intact, so
   a missing key hides data without destroying any. */
function encryptionKey() {
  const hex = (process.env.DATA_ENCRYPTION_KEY ?? "").trim();
  if (!hex) return null;
  if (/^[0-9a-f]{64}$/i.test(hex)) return Buffer.from(hex, "hex");
  reportOnce("DATA_ENCRYPTION_KEY is not 64 hexadecimal characters; new data is NOT being encrypted.");
  return null;
}

/** Whether new values are being encrypted. */
export const encryptionEnabled = () => encryptionKey() !== null;

/** @param {any} value @returns {any} */
export function seal(value) {
  if (value === null || value === undefined || value === "") return value;
  if (typeof value === "string" && value.startsWith(PREFIX)) return value;
  const key = encryptionKey();
  if (!key) return value;

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** @param {string} value */
function open(value) {
  const key = encryptionKey();
  if (!key) {
    reportOnce("The database holds encrypted data and DATA_ENCRYPTION_KEY is missing or malformed.");
    return value;
  }
  try {
    const raw = Buffer.from(value.slice(PREFIX.length), "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
  } catch {
    reportOnce("A stored value could not be decrypted. DATA_ENCRYPTION_KEY is not the key it was written with.");
    return value;
  }
}

/**
 * Decrypts every encrypted value inside a query's result, in place.
 * @param {any} value
 * @returns {any}
 */
export function openDeep(value) {
  if (typeof value === "string") return value.startsWith(PREFIX) ? open(value) : value;
  if (value === null || typeof value !== "object") return value;
  if (!Array.isArray(value)) {
    /* Dates, Decimals and byte arrays hold nothing of ours. */
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
  }
  for (const key of Object.keys(value)) {
    const before = value[key];
    const after = openDeep(before);
    if (after !== before) value[key] = after;
  }
  return value;
}

/**
 * `profiles.data` with its private answers encrypted, past months included.
 * @param {any} data
 * @returns {any}
 */
export function sealProfileData(data) {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return data;
  const out = { ...data };
  for (const key of Object.keys(out)) {
    if (PRIVATE_ANSWERS.has(key)) out[key] = seal(out[key]);
  }
  if (Array.isArray(out.history)) {
    out.history = out.history.map((month) =>
      month && typeof month === "object" ? { ...month, data: sealProfileData(month.data) } : month
    );
  }
  return out;
}

/* Which columns of which tables are encrypted, and how. */
const SEALED_COLUMNS = {
  profiles: { data: sealProfileData },
  store_orders: { address: seal, notes: seal },
  store_customers: { address: seal, notes: seal },
};

/**
 * A Prisma call's arguments with the columns above encrypted.
 * @param {string | undefined} model
 * @param {any} args
 * @returns {any}
 */
export function sealArgs(model, args) {
  const columns = SEALED_COLUMNS[model];
  if (!columns || !args) return args;

  const sealRow = (row) => {
    const out = { ...row };
    for (const [column, sealColumn] of Object.entries(columns)) {
      if (column in out) out[column] = sealColumn(out[column]);
    }
    return out;
  };
  const out = { ...args };
  for (const part of ["data", "create", "update"]) {
    if (out[part]) out[part] = Array.isArray(out[part]) ? out[part].map(sealRow) : sealRow(out[part]);
  }
  return out;
}

/**
 * A stable stand-in for an address or a username that only has to be recognised
 * again, never read back.
 * @param {string} value
 */
export function fingerprint(value) {
  return createHmac("sha256", process.env.SESSION_SECRET ?? "")
    .update(`fingerprint:${value}`)
    .digest("hex")
    .slice(0, 32);
}
