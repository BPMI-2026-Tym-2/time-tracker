import { app } from './app.js';
import { env } from './config/env.js';
import { ensureCategoryNameIndex } from './db/category-name-index.js';
import { ensureTagNameIndexes, ensureCategoryTagIndex } from './db/tag-name-indexes.js';

await Promise.all([ensureTagNameIndexes(), ensureCategoryNameIndex()]);
await ensureCategoryTagIndex();

app.listen(env.port, () => {
  console.log(`Backend listening on http://localhost:${env.port}/api`);
});
