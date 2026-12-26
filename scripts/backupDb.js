"use strict";

/**
 * Creates a full backup of the MongoDB database.
 *
 * Usage:
 *   npm run db:backup
 *   npm run db:backup -- --output=backups/mi-backup
 *   npm run db:backup -- --uri=mongodb://localhost:27017/dulce-tentacion
 *
 * Default URI: MONGODB_URI, falling back to DEV_DB_URL (same as the app).
 * Default output: backups/<timestamp>/ (override with BACKUP_DIR or --output=).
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
} = require("./lib/mongoBackup");

const USAGE = `Usage: npm run db:backup [-- --output=<dir>] [-- --uri=<mongodb-uri>]`;

async function main() {
  const { flags } = parseArgs(process.argv.slice(2));
  if (flags.help) {
    console.log(USAGE);
    return;
  }

  const uri = resolveMongoUri(flags.uri, ["MONGODB_URI", "DEV_DB_URL"]);
  const backupsRoot = path.resolve(
    __dirname,
    "..",
    flags.output || process.env.BACKUP_DIR || "backups"
  );
  const outputDir = path.isAbsolute(backupsRoot) && flags.output
    ? backupsRoot
    : path.join(backupsRoot, timestampForPath());

  const { client, db } = await connect(uri);
  try {
    console.log(`Database: ${db.databaseName} (${redactUri(uri)})`);
    console.log(`Output:   ${outputDir}`);
    const manifest = await writeBackup({
      db,
      outputDir,
      log: (line) => console.log(line),
    });
    const total = Object.values(manifest.collections).reduce(
      (sum, c) => sum + c.documents,
      0
    );
    console.log(
      `Backup complete: ${Object.keys(manifest.collections).length} collections, ` +
        `${total} documents -> ${outputDir}`
    );
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(`Backup failed: ${error.message}`);
  process.exitCode = 1;
});
