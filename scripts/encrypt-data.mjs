/* Encrypts the data that was stored before encryption existed.
 *
 * Run it ONLY after the version of the site that can decrypt is live and has
 * DATA_ENCRYPTION_KEY set — an older version would show people encrypted text.
 *
 *   node --env-file=.env scripts/encrypt-data.mjs                     counts only
 *   node --env-file=.env scripts/encrypt-data.mjs --apply <backup>    writes
 *   node --env-file=.env scripts/encrypt-data.mjs --decrypt           counts only
 *   node --env-file=.env scripts/encrypt-data.mjs --decrypt --apply <backup>
 *
 * <backup> is a new file that receives the rows as they were. It is readable
 * text: keep it off the computer, or delete it once the site has been checked.
 *
 * Safe to run twice: what is already encrypted is left alone. Each row is locked
 * while it is rewritten, so a save made on the site at that moment is not lost.
 */
import fs from "node:fs";
import pg from "pg";
import { databaseSsl } from "../src/lib/databaseSsl.mjs";
import { encryptionEnabled, fingerprint, openDeep, seal, sealProfileData } from "../src/lib/fieldCrypto.mjs";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const DECRYPT = args.includes("--decrypt");
const backupPath = args.find((a) => !a.startsWith("--"));

function die(message) {
  console.error(message);
  process.exit(1);
}

if (!process.env.DIRECT_URL) die("DIRECT_URL is not set. Did you pass --env-file=.env ?");
if (!process.env.SESSION_SECRET) die("SESSION_SECRET is not set.");
if (!encryptionEnabled()) die("DATA_ENCRYPTION_KEY is missing or is not 64 hexadecimal characters.");
if (APPLY && !backupPath) die("Name a backup file: --apply <backup>");

const TABLES = {
  profiles: { columns: ["data"], convert: { data: sealProfileData } },
  store_orders: { columns: ["address", "notes"], convert: { address: seal, notes: seal } },
  store_customers: { columns: ["address", "notes"], convert: { address: seal, notes: seal } },
};

const client = new pg.Client({ connectionString: process.env.DIRECT_URL, ssl: databaseSsl(process.env.DIRECT_URL) });
await client.connect();

try {
  await client.query("BEGIN");
  const backup = {};

  for (const [table, { columns, convert }] of Object.entries(TABLES)) {
    const { rows } = await client.query(
      `SELECT id, ${columns.join(", ")} FROM public.${table} ORDER BY id ${APPLY ? "FOR UPDATE" : ""}`
    );
    backup[table] = structuredClone(rows);

    let changed = 0;
    for (const row of rows) {
      const before = JSON.stringify(columns.map((c) => row[c]));
      const plain = openDeep(structuredClone(row));
      if (JSON.stringify(plain).includes('"enc:v1:')) {
        throw new Error(`${table} ${row.id}: holds a value this key cannot decrypt. Nothing was changed.`);
      }
      /* Re-encrypting gives different text every time, so a row is only
         rewritten when something in it is still readable. */
      const next = columns.map((c) => (DECRYPT ? plain[c] : convert[c](row[c])));
      if (JSON.stringify(next) === before) continue;

      /* What was written must read back as what was there. */
      const readBack = openDeep(structuredClone(next));
      if (JSON.stringify(readBack) !== JSON.stringify(columns.map((c) => plain[c]))) {
        throw new Error(`${table} ${row.id}: did not survive the round trip. Nothing was changed.`);
      }

      changed++;
      if (APPLY) {
        await client.query(
          `UPDATE public.${table} SET ${columns.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`,
          [row.id, ...next]
        );
      }
    }
    console.log(`${table}: ${changed} of ${rows.length} rows ${APPLY ? "rewritten" : "to rewrite"}`);
  }

  if (!DECRYPT) {
    /* The old counters name addresses and usernames in readable text. They are
       only counters: at worst, someone locked out a minute ago may try again. */
    const OLD_COUNTERS = `FROM public.login_attempts WHERE key !~ '[0-9a-f]{32}'`;
    const counters = await client.query(APPLY ? `DELETE ${OLD_COUNTERS}` : `SELECT 1 ${OLD_COUNTERS}`);
    console.log(`login_attempts: ${counters.rowCount} old rows ${APPLY ? "deleted" : "to delete"}`);

    const { rows } = await client.query(
      `SELECT id, client_ip FROM public.upload_sessions WHERE client_ip IS NOT NULL AND client_ip !~ '^[0-9a-f]{32}$'`
    );
    if (APPLY) {
      for (const row of rows) {
        await client.query(`UPDATE public.upload_sessions SET client_ip = $2 WHERE id = $1`, [
          row.id,
          fingerprint(row.client_ip),
        ]);
      }
    }
    console.log(`upload_sessions: ${rows.length} addresses ${APPLY ? "replaced" : "to replace"}`);
  }

  if (APPLY) {
    /* `wx` refuses to overwrite an earlier backup. Written before the commit, so
       there is never a change without one. */
    fs.writeFileSync(backupPath, JSON.stringify(backup), { flag: "wx" });
    await client.query("COMMIT");
    console.log(`done. Previous rows saved to ${backupPath}`);
  } else {
    await client.query("ROLLBACK");
    console.log("\ndry run — pass --apply <backup> to write");
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end();
}
