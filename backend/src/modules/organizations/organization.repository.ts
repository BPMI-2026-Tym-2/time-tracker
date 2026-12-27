import { prisma } from '../../db/prisma.js';
import type { Prisma } from '@prisma/client';

export type OrganizationOwnerRecord = {
  id: string;
  name: string;
  surname: string;
};

export type OrganizationSettingsRecord = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  metadata?: string | null;
};

export function findOrganizationById(id: string) {
  return prisma.organization.findUnique({
    where: { id },
    select: { id: true, name: true, slug: true, description: true, metadata: true },
  });
}

export async function findOrganizationOwner(
  organizationId: string,
): Promise<OrganizationOwnerRecord | null> {
  const member = await prisma.member.findFirst({
    where: {
      organizationId,
      role: 'owner',
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          surname: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  return member?.user ?? null;
}

export function updateOrganizationName(id: string, name: string) {
  return prisma.organization.update({
    where: { id },
    data: { name },
  });
}

export async function updateOrganizationSettings(
  id: string,
  input: { name: string; description?: string | null },
) {
  let metadata: string | undefined = undefined;
  if (input.description !== undefined) {
    const existing = await prisma.organization.findUnique({
      where: { id },
      select: { metadata: true },
    });
    let metaObj: Record<string, unknown> = {};
    if (existing?.metadata) {
      try {
        metaObj = JSON.parse(existing.metadata);
      } catch {
        metaObj = {};
      }
    }
    metaObj.description = input.description;
    metadata = JSON.stringify(metaObj);
  }

  return prisma.organization.update({
    where: { id },
    data: {
      name: input.name,
      ...(input.description !== undefined ? { description: input.description ?? '' } : {}),
      ...(metadata !== undefined ? { metadata } : {}),
    },
  });
}

export function findOrganizationMembers(params: {
  where: Prisma.MemberWhereInput;
  skip: number;
  take: number;
  order: Prisma.SortOrder;
}) {
  return prisma.member.findMany({
    where: params.where,
    include: {
      user: {
        select: {
          id: true,
          name: true,
          surname: true,
          email: true,
        },
      },
    },
    orderBy: [{ createdAt: params.order }, { id: 'asc' }],
    skip: params.skip,
    take: params.take,
  });
}

export function countOrganizationMembers(where: Prisma.MemberWhereInput) {
  return prisma.member.count({ where });
}

export function findUserOrganizations(params: {
  where: Prisma.MemberWhereInput;
  orderBy: Prisma.MemberOrderByWithRelationInput;
  skip: number;
  take: number;
}) {
  return prisma.member.findMany({
    where: params.where,
    include: {
      organization: true,
    },
    orderBy: params.orderBy,
    skip: params.skip,
    take: params.take,
  });
}

export function countUserOrganizations(where: Prisma.MemberWhereInput) {
  return prisma.member.count({ where });
}

async function findOrganizationDetailById(organizationId: string, userId: string) {
  const [organization, ownerMember, currentMember, memberCount] = await Promise.all([
    prisma.organization.findUnique({ where: { id: organizationId } }),
    // Nejstarší vlastník; chybějící vlastník nesmí shodit endpoint
    prisma.member.findFirst({
      where: { organizationId, role: 'owner' },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { id: true, name: true, surname: true } } },
    }),
    prisma.member.findFirst({
      where: { organizationId, userId },
      select: { role: true },
    }),
    prisma.member.count({ where: { organizationId } }),
  ]);

  if (!organization) {
    return null;
  }

  return {
    organization,
    owner: ownerMember?.user ?? null,
    memberCount,
    currentUserRole: currentMember?.role ?? null,
  };
}

function findMember(organizationId: string, memberId: string) {
  return prisma.member.findFirst({
    where: { id: memberId, organizationId },
    select: { id: true, userId: true },
  });
}

// Prohodí role owner ↔ member v jedné transakci. Vrátí null, pokud volající už není vlastník.
function transferOwnership(organizationId: string, ownerUserId: string, memberId: string) {
  return prisma.$transaction(async (tx) => {
    const demoted = await tx.member.updateMany({
      where: { organizationId, userId: ownerUserId, role: 'owner' },
      data: { role: 'member' },
    });
    if (demoted.count === 0) return null;

    return tx.member.update({
      where: { id: memberId },
      data: { role: 'owner' },
      include: { user: { select: { id: true, name: true, surname: true, email: true } } },
    });
  });
}

function insertOrganizationTags(
  organizationId: string,
  tags: Prisma.TagCreateWithoutOrganizationInput[],
) {
  return prisma.organization.update({
    where: { id: organizationId },
    data: { tagModels: { create: tags } },
  });
}

function insertOrganizationCategories(
  organizationId: string,
  categories: Prisma.CategoryCreateWithoutOrganizationInput[],
) {
  return prisma.organization.update({
    where: { id: organizationId },
    data: { categoryModels: { create: categories } },
  });
}

const organizationRepository = {
  insertOrganizationTags,
  insertOrganizationCategories,
  findMember,
  transferOwnership,
  findOrganizationById,
  findOrganizationDetailById,
  findOrganizationOwner,
  updateOrganizationName,
  updateOrganizationSettings,
  findOrganizationMembers,
  countOrganizationMembers,
  findUserOrganizations,
  countUserOrganizations,
};

export default organizationRepository;
