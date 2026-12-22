import type { Prisma } from '@prisma/client';
import { AppError } from '../../shared/errors/app-error.js';
import { findScopedTagsByIds, type TagScope } from '../tags/tag.repository.js';
import { duplicateTagNameMessage } from '../tags/tag-name.js';

type Tx = Prisma.TransactionClient;

// Keep activity references valid when a category is removed. If another free
// tag already has this name, retain both records without renaming either one.
export async function releaseTags(tx: Tx, categoryId: string, keep: string[]) {
  const where = { categoryId, id: { notIn: keep } };
  for (const tag of await tx.personalTag.findMany({ where })) {
    const other = await tx.personalTag.findFirst({
      where: {
        userId: tag.userId,
        normalizedName: tag.normalizedName,
        OR: [{ categoryId: null }, { categoryId: { isSet: false } }],
      },
    });
    await tx.personalTag.update({
      where: { id: tag.id },
      data: { categoryId: null, detachedId: other ? tag.id : null },
    });
  }
  for (const tag of await tx.tag.findMany({ where })) {
    const other = await tx.tag.findFirst({
      where: {
        organizationId: tag.organizationId,
        normalizedName: tag.normalizedName,
        OR: [{ categoryId: null }, { categoryId: { isSet: false } }],
      },
    });
    await tx.tag.update({
      where: { id: tag.id },
      data: { categoryId: null, detachedId: other ? tag.id : null },
    });
  }
}

export async function assignTags(tx: Tx, scope: TagScope, categoryId: string, ids: string[]) {
  const tags = await findScopedTagsByIds(
    tx,
    'userId' in scope ? scope.userId : '',
    'organizationId' in scope ? scope.organizationId : null,
    ids,
  );
  const byId = new Map(tags.map((tag) => [tag.id, tag] as const));
  if (byId.size !== ids.length)
    throw new AppError('Některé štítky nejsou v tomto rozsahu dostupné.', 400);
  if (new Set(tags.map((tag) => tag.normalizedName)).size !== ids.length)
    throw new AppError(duplicateTagNameMessage, 409);
  await releaseTags(tx, categoryId, ids);
  const result = [];
  for (const id of ids) {
    const tag = byId.get(id)!;
    if (tag.categoryId === categoryId) {
      result.push(tag);
      continue;
    }
    const data = { categoryId, detachedId: null };
    if (!tag.categoryId) {
      result.push(
        'userId' in scope
          ? await tx.personalTag.update({ where: { id, ...scope }, data })
          : await tx.tag.update({ where: { id, ...scope }, data }),
      );
    } else {
      const copy = {
        categoryId,
        name: tag.name,
        normalizedName: tag.normalizedName,
        description: tag.description,
        color: tag.color ?? 'blue',
      };
      result.push(
        'userId' in scope
          ? await tx.personalTag.create({ data: { ...scope, ...copy } })
          : await tx.tag.create({ data: { ...scope, ...copy } }),
      );
    }
  }
  return result;
}
