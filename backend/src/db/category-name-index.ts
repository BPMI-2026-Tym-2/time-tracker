import { prisma } from './prisma.js';

export function ensureCategoryNameIndex() {
  // Personal categories have either a null or missing organizationId.
  return prisma.$runCommandRaw({
    createIndexes: 'category',
    indexes: [
      {
        key: { organizationId: 1, name: 1 },
        name: 'category_organizationId_name_key',
        unique: true,
        partialFilterExpression: { organizationId: { $type: 'string' } },
        collation: { locale: 'simple' },
      },
    ],
  });
}
