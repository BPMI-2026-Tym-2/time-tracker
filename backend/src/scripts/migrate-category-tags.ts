import { prisma } from '../db/prisma.js';
import {
  ensureCategoryTagIndex,
  ensureTagNameIndexes,
  tagNameIndexes,
  legacyTagIndex,
} from '../db/tag-name-indexes.js';
import { assignTags } from '../modules/categories/category-tags.js';
import { findScopedTagsByIds } from '../modules/tags/tag.repository.js';

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--apply'))
    throw new Error('Expected --apply or no arguments');
  const categories = await prisma.category.findMany({
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const seen = new Map<string, string[]>();
  let copies = 0;
  for (const c of categories) {
    if (!c.organizationId && !c.userId) throw new Error('Missing category owner: ' + c.id);
    const tags = await findScopedTagsByIds(prisma, c.userId ?? '', c.organizationId, c.tagIds);
    if (
      tags.length !== c.tagIds.length ||
      new Set(tags.map((t) => t.normalizedName)).size !== tags.length
    )
      throw new Error('Missing or duplicate tags in category ' + c.id);
    for (const tag of tags) {
      if (seen.has(tag.id)) copies++;
      seen.set(tag.id, [...(seen.get(tag.id) ?? []), c.id]);
    }
  }
  console.log({ categories: categories.length, copies });
  if (!args.length) return;
  await ensureTagNameIndexes(true);
  for (const { collection, owner } of tagNameIndexes) {
    const index = await legacyTagIndex(collection, owner);
    if (index) {
      await prisma.$runCommandRaw({ dropIndexes: collection, index });
    }
  }
  // Oldest category keeps the original. Each subsequent link and its
  // activity references move together, so interrupted runs can be resumed.
  for (const c of categories) {
    if (!c.tagIds.length) continue;
    await prisma.$transaction(async (tx) => {
      const scope = c.organizationId ? { organizationId: c.organizationId } : { userId: c.userId! };
      const tags = await assignTags(tx, scope, c.id, c.tagIds);
      const ids = tags.map((t) => t.id);
      if (ids.every((id, i) => id === c.tagIds[i])) return;
      await tx.category.update({ where: { id: c.id }, data: { tagIds: ids } });
      const activities = await tx.activity.findMany({
        where: {
          categoryIds: { has: c.id },
          tagIds: { hasSome: c.tagIds },
          ...(c.organizationId
            ? scope
            : { ...scope, OR: [{ organizationId: null }, { organizationId: { isSet: false } }] }),
        },
      });
      for (const activity of activities) {
        const next = new Set(activity.tagIds);
        for (const [i, old] of c.tagIds.entries()) {
          if (ids[i] === old || !next.has(old)) continue;
          const owners = seen.get(old)!;
          if (!owners.some((other) => other !== c.id && activity.categoryIds.includes(other)))
            next.delete(old);
          next.add(ids[i]);
        }
        await tx.activity.update({ where: { id: activity.id }, data: { tagIds: [...next] } });
      }
    });
    for (const id of c.tagIds) {
      const owners = seen.get(id)!;
      if (owners[0] !== c.id)
        seen.set(
          id,
          owners.filter((other) => other !== c.id),
        );
    }
  }
  await ensureCategoryTagIndex();
}
try {
  await main();
} finally {
  await prisma.$disconnect();
}
