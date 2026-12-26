"use strict";

/**
 * Restores a backup created with scripts/backupDb.js.
 *
 * Usage:
 *   npm run db:restore -- backups/<timestamp>              # dry-run: shows the plan, writes nothing
 *   npm run db:restore -- backups/<timestamp> --yes        # replace collections from the backup
 *   npm run db:restore -- backups/<timestamp> --yes --merge
 *        upsert by _id instead of replacing (never deletes)
 *   npm run db:restore -- backups/<timestamp> --yes --no-safety-backup
 *   npm run db:restore -- backups/<timestamp> --yes --uri=mongodb://localhost:27017/other-db
 *
 * Default target URI: TARGET_MONGODB_URI, falling back to MONGODB_URI / DEV_DB_URL.
 * Unless --no-safety-backup is passed, a backup of the current target database
 * is written to backups/<timestamp>-pre-restore/ before anything is modified.
 * The backup files' SHA-256 checksums are verified before connecting.
 */

const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const {
  parseArgs,
  resolveMongoUri,
  redactUri,
  timestampForPath,
  connect,
  writeBackup,
  readBackup,
  restoreBackup,
} = require("./lib/mongoBackup");

const USAGE = `Usage: npm run db:restore -- <backup-dir> [--yes] [--merge]
       [--no-safety-backup] [--uri=<mongodb-uri>] [--db=<database>]`;

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || positional.length !== 1) {
    console.error(USAGE);
    if (!flags.help) process.exitCode = 2;
    return;
  }

  const mode = flags.merge ? "merge" : "replace";
  const uri = resolveMongoUri(flags.uri, [
    "TARGET_MONGODB_URI",
    "MONGODB_URI",
    "DEV_DB_URL",
  ]);

  // Verify the backup (manifest + checksums) before touching any database.
  const backup = await readBackup(positional[0]);
  const names = Object.keys(backup.collections);

  console.log(`Backup:  ${backup.dir}`);
  console.log(
    `         created ${backup.manifest.createdAt} from database "${backup.manifest.sourceDatabase}"`
  );
  console.log(`Target:  ${redactUri(uri)}${flags.db ? ` (database: ${flags.db})` : ""}`);
  console.log(`Mode:    ${mode}`);
  for (const name of names) {
    const { docs } = backup.collections[name];
    console.log(`  - ${name}: ${docs.length} documents`);
  }

  if (!flags.yes) {
    console.log(
      "\nDRY-RUN: nothing was written. Re-run with --yes to apply this restore."
    );
    if (mode === "replace") {
      console.log(
        "WARNING: --yes in replace mode DROPS and recreates the collections listed above " +
          "in the target database. Collections not in the backup are left untouched."
      );
    }
    return;
  }

  const { client, db } = await connect(uri, flags.db);
  try {
    console.log(`Target database: "${db.databaseName}"`);

    if (!flags["no-safety-backup"]) {
      const backupsRoot = process.env.BACKUP_DIR
        ? path.resolve(__dirname, "..", process.env.BACKUP_DIR)
        : path.join(__dirname, "..", "backups");
      const safetyDir = path.join(backupsRoot, `${timestampForPath()}-pre-restore`);
      console.log(`Safety backup of the current target -> ${safetyDir}`);
      await writeBackup({
        db,
        outputDir: safetyDir,
        log: (line) => console.log(line),
      });
    }

    const summary = await restoreBackup({
      db,
      backup,
      mode,
      log: (line) => console.log(line),
    });
    const total = Object.values(summary).reduce((sum, n) => sum + n, 0);
    console.log(`Restore complete (${mode}): ${names.length} collections, ${total} documents.`);
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(`Restore failed: ${error.message}`);
  process.exitCode = 1;
});
