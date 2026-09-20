import { createDatabaseBackup } from '../src/backup-service.js';
import { loadConfig } from '../src/config.js';

const config = loadConfig();
const destination = process.env.GROWTH_BACKUP_DIRECTORY;
if (!destination) throw new Error('GROWTH_BACKUP_DIRECTORY is required');
console.log(JSON.stringify(createDatabaseBackup(config.databasePath, destination)));
