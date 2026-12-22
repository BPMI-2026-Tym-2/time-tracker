import { prisma } from './prisma.js';

export const tagNameIndexes = [
  { collection: 'personalTag', owner: 'userId', name: 'personalTag_category_name_key' },
  { collection: 'tag', owner: 'organizationId', name: 'tag_category_name_key' },
] as const;

export async function legacyTagIndex(collection: string, owner: string) {
  const name = collection + '_' + owner + '_normalizedName_key';
  const result = await prisma.$runCommandRaw({ listIndexes: collection });
  const cursor = result.cursor as { firstBatch: { name: string }[] };
  return cursor.firstBatch.some((index) => index.name === name) ? name : undefined;
}

// A unique multikey index prevents two categories from referencing one tag.
// Empty arrays must be excluded because MongoDB indexes them as undefined.
export async function ensureCategoryTagIndex() {
  await prisma.$runCommandRaw({
    createIndexes: 'category',
    indexes: [
      {
        name: 'category_tagIds_unique',
        key: { tagIds: 1 },
        unique: true,
        partialFilterExpression: { 'tagIds.0': { $exists: true } },
      },
    ],
  });
}

export async function ensureTagNameIndexes(migrating = false) {
  const options = { limit: 1, projection: { _id: 1 } };
  const filter = { normalizedName: { $not: { $type: 'string' } } };
  const [personal, group] = await Promise.all([
    prisma.personalTag.findRaw({ filter, options }),
    prisma.tag.findRaw({ filter, options }),
  ]);
  if ([personal, group].some((documents) => !Array.isArray(documents) || documents.length > 0)) {
    throw new Error('Tag names must be backfilled before startup. See docs/backend/database.md.');
  }

  await Promise.all(
    tagNameIndexes.map(({ collection, owner, name }) =>
      prisma.$runCommandRaw({
        createIndexes: collection,
        indexes: [
          {
            key: { [owner]: 1, categoryId: 1, detachedId: 1, normalizedName: 1 },
            name,
            unique: true,
          },
        ],
      }),
    ),
  );

  if (!migrating) {
    for (const { collection, owner } of tagNameIndexes) {
      if (await legacyTagIndex(collection, owner))
        throw new Error('Run db:category-tags before startup. See docs/backend/database.md');
    }
  }
}
