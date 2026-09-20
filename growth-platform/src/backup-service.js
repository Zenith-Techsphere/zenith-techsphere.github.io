import { createHash } from 'node:crypto';
import { constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync, gzipSync } from 'node:zlib';

function checksum(filename) {
  return createHash('sha256').update(readFileSync(filename)).digest('hex');
}

export function createDatabaseBackup(source, destinationDirectory, now = new Date()) {
  if (source === ':memory:') throw new Error('an in-memory database cannot be backed up');
  const sourcePath = resolve(source);
  const directory = resolve(destinationDirectory);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(sourcePath);
  const stamp = now.toISOString().replaceAll(':', '-').replaceAll('.', '-');
  const onlineCopyPath = join(directory, `growth-platform-${stamp}.sqlite`);
  const escapedDestination = onlineCopyPath.replaceAll("'", "''");
  database.exec(`VACUUM INTO '${escapedDestination}'`);
  database.close();
  verifySqliteFile(onlineCopyPath, 'backup integrity check failed');
  const backupPath = `${onlineCopyPath}.gz`;
  writeFileSync(backupPath, gzipSync(readFileSync(onlineCopyPath), { level: 9 }), { mode: 0o600 });
  const manifest = {
    source: basename(sourcePath), backup: basename(backupPath), createdAt: now.toISOString(),
    compression: 'gzip', sha256: checksum(backupPath),
    uncompressedBytes: statSync(onlineCopyPath).size, compressedBytes: statSync(backupPath).size,
  };
  writeFileSync(`${backupPath}.json`, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  rmSync(onlineCopyPath);
  verifyDatabaseBackup(backupPath);
  return { backupPath, manifestPath: `${backupPath}.json`, manifest };
}

function verifySqliteFile(filename, message) {
  const database = new DatabaseSync(filename, { readOnly: true });
  const integrity = database.prepare('PRAGMA integrity_check').get();
  const migrations = database.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get();
  database.close();
  if (integrity.integrity_check !== 'ok') throw new Error(message);
  return Number(migrations.count);
}

export function verifyDatabaseBackup(backupPath) {
  const resolved = resolve(backupPath);
  const manifest = JSON.parse(readFileSync(`${resolved}.json`, 'utf8'));
  if (checksum(resolved) !== manifest.sha256) throw new Error('backup checksum does not match its manifest');
  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'zenith-growth-verify-'));
  const temporaryDatabase = join(temporaryDirectory, 'backup.sqlite');
  try {
    writeFileSync(temporaryDatabase, gunzipSync(readFileSync(resolved)), { mode: 0o600 });
    return { valid: true, migrations: verifySqliteFile(temporaryDatabase, 'backup integrity check failed'), manifest };
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

export function restoreDatabaseBackup(backupPath, targetPath, { confirm = false, replace = false } = {}) {
  if (!confirm) throw new Error('restore requires explicit confirmation');
  verifyDatabaseBackup(backupPath);
  const target = resolve(targetPath);
  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'zenith-growth-restore-'));
  const temporaryDatabase = join(temporaryDirectory, 'restore.sqlite');
  try {
    writeFileSync(temporaryDatabase, gunzipSync(readFileSync(resolve(backupPath))), { mode: 0o600 });
    verifySqliteFile(temporaryDatabase, 'restored database integrity check failed');
    copyFileSync(temporaryDatabase, target, replace ? 0 : constants.COPYFILE_EXCL);
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
  return { restored: true, targetPath: target };
}
