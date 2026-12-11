import { app } from './app.js';
import { env } from './config/env.js';
import { ensureTagNameIndexes } from './db/tag-name-indexes.js';

await ensureTagNameIndexes();

app.listen(env.port, () => {
  console.log(`Backend listening on http://localhost:${env.port}/api`);
});
