import { loadConfig } from './config.js';
import { createApp } from './create-app.js';

async function main() {
  const config = loadConfig();
  const app = await createApp(config);
  await app.listen(config.API_PORT);
  console.log(`API listening on http://localhost:${config.API_PORT}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
