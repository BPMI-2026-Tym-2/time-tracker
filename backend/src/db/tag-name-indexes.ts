import { prisma } from './prisma.js';

export const tagNameIndexes = [
  { collection: 'personalTag', owner: 'userId', name: 'personalTag_userId_normalizedName_key' },
  { collection: 'tag', owner: 'organizationId', name: 'tag_organizationId_normalizedName_key' },
] as const;

export async function ensureTagNameIndexes() {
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
        indexes: [{ key: { [owner]: 1, normalizedName: 1 }, name, unique: true }],
      }),
    ),
  );
}
