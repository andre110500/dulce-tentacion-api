"use strict";

/**
 * Shared backup/restore logic for MongoDB.
 *
 * Backup format (version 1):
 *   backups/<timestamp>/
 *     manifest.json          - metadata, per-collection counts, SHA-256 and indexes
 *     <collection>.json      - NDJSON, one document per line (BSON Extended JSON,
 *                              canonical) so ObjectId/Date/number types round-trip.
 *
 * No credentials are ever stored in the manifest or printed to the console.
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { once } = require("events");
const { MongoClient, BSON } = require("mongodb");

const MANIFEST_VERSION = 1;
const SYSTEM_COLLECTION_PREFIX = "system.";
const INSERT_BATCH_SIZE = 1000;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (const arg of argv) {
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    if (eq === -1) {
      flags[arg.slice(2)] = true;
    } else {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
    }
  }
  return { positional, flags };
}

function resolveMongoUri(explicitUri, envNames) {
  const uri =
    explicitUri ||
    envNames.map((name) => process.env[name]).find(Boolean);
  if (!uri) {
    throw new Error(
      `Missing MongoDB URI. Set one of: ${envNames.join(", ")}, or pass --uri=<uri>`
    );
  }
  return uri;
}

function redactUri(uri) {
  try {
    const url = new URL(uri);
    if (url.password) url.password = "***";
    if (url.username) url.username = "***";
    return url.toString();
  } catch {
    return "<unparseable-uri>";
  }
}

function collectionFileName(collectionName) {
  return `${encodeURIComponent(collectionName)}.json`;
}

function timestampForPath(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
  );
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function sanitizeIndexSpec(index) {
  const options = { ...index };
  delete options.key;
  delete options.v; // managed by the server
  delete options.ns; // database-specific, recreated on the target
  return { keys: index.key, options };
}

async function connect(uri, databaseName) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const db = client.db(databaseName || undefined);
  return { client, db };
}

/**
 * Writes a full backup of `db` into `outputDir` (must not exist yet).
 * Writes to a temporary sibling directory first and renames at the end,
 * so a failed backup never looks like a valid one.
 */
async function writeBackup({ db, outputDir, log = () => {} }) {
  if (fs.existsSync(outputDir)) {
    throw new Error(`Output directory already exists: ${outputDir}`);
  }
  const tmpDir = `${outputDir}.tmp-${process.pid}`;
  fs.mkdirSync(path.dirname(path.resolve(outputDir)), { recursive: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  try {
    const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
      .map((c) => c.name)
      .filter((name) => !name.startsWith(SYSTEM_COLLECTION_PREFIX))
      .sort();

    const manifest = {
      version: MANIFEST_VERSION,
      createdAt: new Date().toISOString(),
      sourceDatabase: db.databaseName,
      collections: {},
    };

    for (const name of collections) {
      const collection = db.collection(name);
      const fileName = collectionFileName(name);
      const filePath = path.join(tmpDir, fileName);
      const stream = fs.createWriteStream(filePath, { encoding: "utf8" });
      let documents = 0;

      try {
        const cursor = collection.find({}).batchSize(500);
        for await (const doc of cursor) {
          const line = BSON.EJSON.stringify(doc, { relaxed: false }) + "\n";
          documents += 1;
          if (!stream.write(line)) {
            await once(stream, "drain");
          }
        }
      } finally {
        stream.end();
        await once(stream, "finish");
      }

      const indexes = (await collection.indexes())
        .filter((index) => index.name !== "_id_")
        .map(sanitizeIndexSpec);

      manifest.collections[name] = {
        file: fileName,
        documents,
        sha256: await sha256File(filePath),
        indexes,
      };
      log(`  backed up ${name}: ${documents} documents`);
    }

    fs.writeFileSync(
      path.join(tmpDir, "manifest.json"),
      JSON.stringify(manifest, null, 2) + "\n"
    );
    fs.renameSync(tmpDir, outputDir);
    return manifest;
  } catch (error) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw error;
  }
}

/**
 * Loads and verifies a backup directory. Throws before anything is written
 * if the manifest is missing/invalid or a file's SHA-256 does not match.
 */
async function readBackup(backupPath) {
  let dir = path.resolve(backupPath);
  if (fs.existsSync(dir) && fs.statSync(dir).isFile()) {
    dir = path.dirname(dir); // allow passing manifest.json directly
  }

  const manifestPath = path.join(dir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Backup manifest not found: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.version !== MANIFEST_VERSION) {
    throw new Error(
      `Unsupported backup version: ${manifest.version} (expected ${MANIFEST_VERSION})`
    );
  }
  if (!manifest.collections || typeof manifest.collections !== "object") {
    throw new Error("Invalid backup manifest: missing collections");
  }

  const collections = {};
  for (const [name, meta] of Object.entries(manifest.collections)) {
    const filePath = path.join(dir, meta.file);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing backup file for collection "${name}": ${filePath}`);
    }
    const actualHash = await sha256File(filePath);
    if (actualHash !== meta.sha256) {
      throw new Error(
        `Checksum mismatch for "${meta.file}": backup is corrupt or was modified. Aborting.`
      );
    }
    const lines = fs
      .readFileSync(filePath, "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0);
    const docs = lines.map((line) => BSON.EJSON.parse(line, { relaxed: false }));
    if (docs.length !== meta.documents) {
      throw new Error(
        `Document count mismatch for "${name}": manifest=${meta.documents}, file=${docs.length}`
      );
    }
    collections[name] = { docs, indexes: meta.indexes || [] };
  }

  return { dir, manifest, collections };
}

function chunks(array, size) {
  const out = [];
  for (let i = 0; i < array.length; i += size) {
    out.push(array.slice(i, i + size));
  }
  return out;
}

async function createIndexes(collection, indexes) {
  if (!indexes || indexes.length === 0) return;
  await collection.createIndexes(
    indexes.map((index) => ({ key: index.keys, ...index.options }))
  );
}

/**
 * Restores a verified backup into `db`.
 *   mode "replace": drops each backed-up collection and re-inserts its documents.
 *                   Collections not present in the backup are left untouched.
 *   mode "merge":   upserts by _id (never deletes anything).
 * Returns a summary { collectionName: insertedOrUpsertedCount }.
 */
async function restoreBackup({ db, backup, mode = "replace", log = () => {} }) {
  if (mode !== "replace" && mode !== "merge") {
    throw new Error(`Unknown restore mode: ${mode}`);
  }
  const summary = {};

  for (const [name, { docs, indexes }] of Object.entries(backup.collections)) {
    const collection = db.collection(name);

    if (mode === "replace") {
      await db
        .dropCollection(name)
        .catch((error) => {
          if (error.code !== 26) throw error; // 26 = NamespaceNotFound
        });
      for (const batch of chunks(docs, INSERT_BATCH_SIZE)) {
        if (batch.length > 0) {
          await collection.insertMany(batch, { ordered: true });
        }
      }
      await createIndexes(collection, indexes);
      const count = await collection.countDocuments();
      if (count !== docs.length) {
        throw new Error(
          `Restore verification failed for "${name}": expected ${docs.length} documents, found ${count}`
        );
      }
      summary[name] = count;
      log(`  restored ${name}: ${count} documents`);
    } else {
      let written = 0;
      const withoutId = docs.filter((doc) => doc._id === undefined);
      const withId = docs.filter((doc) => doc._id !== undefined);
      for (const batch of chunks(withId, INSERT_BATCH_SIZE)) {
        const ops = batch.map((doc) => ({
          updateOne: {
            filter: { _id: doc._id },
            update: { $set: doc },
            upsert: true,
          },
        }));
        const result = await collection.bulkWrite(ops, { ordered: false });
        written += result.upsertedCount + result.modifiedCount;
      }
      for (const batch of chunks(withoutId, INSERT_BATCH_SIZE)) {
        if (batch.length > 0) {
          const result = await collection.insertMany(batch, { ordered: false });
          written += result.insertedCount;
        }
      }
      await createIndexes(collection, indexes);
      summary[name] = written;
      log(`  merged ${name}: ${written} documents written`);
    }
  }

  return summary;
}

module.exports = {
  MANIFEST_VERSION,
  parseArgs,
  resolveMongoUri,
  redactUri,
  timestampForPath,
  sha256File,
  connect,
  writeBackup,
  readBackup,
  restoreBackup,
};
