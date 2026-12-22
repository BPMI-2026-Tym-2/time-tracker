import { prisma } from '../db/prisma.js';
import { ensureTagNameIndexes, tagNameIndexes } from '../db/tag-name-indexes.js';
import { normalizeTagName } from '../modules/tags/tag-name.js';

const batchSize = 500;
type Target = (typeof tagNameIndexes)[number];
type TagName = { id: string; scope: string; name: string; normalizedName: string };
type Audit = { target: Target; changes: TagName[]; conflicts: string[] };

async function audit(target: Target): Promise<Audit> {
  const { collection, owner } = target;
  const byScopeAndName = new Map<string, TagName>();
  const changes: TagName[] = [];
  const conflicts: string[] = [];
  let afterId: string | undefined;

  for (;;) {
    const args = {
      filter: afterId === undefined ? {} : { _id: { $gt: afterId } },
      options: {
        limit: batchSize,
        sort: { _id: 1 },
        projection: {
          _id: 1,
          [owner]: 1,
          categoryId: 1,
          detachedId: 1,
          name: 1,
          normalizedName: 1,
        },
      },
    };
    const documents =
      collection === 'personalTag'
        ? await prisma.personalTag.findRaw(args)
        : await prisma.tag.findRaw(args);
    if (!Array.isArray(documents)) throw new Error('Unexpected MongoDB response for ' + collection);
    for (const document of documents) {
      const { _id: id, name, normalizedName: savedName } = document;
      const scope = document[owner];
      if (typeof id !== 'string' || typeof scope !== 'string' || typeof name !== 'string') {
        throw new Error('Invalid legacy tag in ' + collection + ' with ID ' + String(id));
      }

      const normalizedName = normalizeTagName(name);
      const tag = { id, scope, name, normalizedName };
      const key = JSON.stringify([scope, document.categoryId, document.detachedId, normalizedName]);
      const first = byScopeAndName.get(key);
      if (first) {
        conflicts.push(JSON.stringify({ collection, scope, normalizedName, ids: [first.id, id] }));
      } else {
        byScopeAndName.set(key, tag);
      }
      if (savedName !== normalizedName) changes.push(tag);
      afterId = id;
    }
    if (documents.length < batchSize) break;
  }

  return { target, changes, conflicts };
}

async function applyBackfill({ target: { collection, owner }, changes }: Audit) {
  for (let offset = 0; offset < changes.length; offset += batchSize) {
    const batch = changes.slice(offset, offset + batchSize);
    const result = await prisma.$runCommandRaw({
      update: collection,
      updates: batch.map(({ id, scope, name, normalizedName }) => ({
        q: { _id: id, [owner]: scope, name },
        u: { $set: { normalizedName } },
      })),
    });
    if (result.writeErrors || result.writeConcernError || result.n !== batch.length) {
      throw new Error(
        'Backfill stopped for ' + collection + '. Fix the cause and run the audit again.',
      );
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--apply')) {
    throw new Error('Usage: npm run db:tag-names --workspace backend -- [--apply]');
  }
  const plan = await Promise.all(tagNameIndexes.map(audit));
  const conflicts = plan.flatMap(({ conflicts }) => conflicts);
  if (conflicts.length > 0) {
    console.error(conflicts.join('\n'));
    throw new Error('Duplicate tag names found. Resolve the listed records before backfilling.');
  }
  console.log(
    plan.map(({ target, changes }) => target.collection + ': ' + changes.length).join('\n'),
  );
  if (!args.length) {
    console.log('Audit only. No documents or indexes were changed.');
    return;
  }
  for (const collection of plan) await applyBackfill(collection);
  await ensureTagNameIndexes(true);
  console.log('Tag names are backfilled and both unique indexes are installed.');
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
