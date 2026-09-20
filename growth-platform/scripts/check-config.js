import { loadConfig, validateProductionConfig } from '../src/config.js';

const config = loadConfig();
const errors = validateProductionConfig(config);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ valid: true, environment: config.environment, host: config.host, port: config.port, databasePath: config.databasePath, publicOrigin: config.publicOrigin, publicApiOrigin: config.publicApiOrigin, privateOrigin: config.privateOrigin, turnstileConfigured: Boolean(config.turnstileSecret) }));
}
