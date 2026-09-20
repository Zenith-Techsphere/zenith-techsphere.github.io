import { verifyDatabaseBackup } from '../src/backup-service.js';

const backupPath = process.argv[2];
if (!backupPath) throw new Error('usage: npm run backup:verify -- /absolute/path/to/backup.sqlite.gz');
console.log(JSON.stringify(verifyDatabaseBackup(backupPath)));
