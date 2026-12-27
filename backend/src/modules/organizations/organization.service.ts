import { randomUUID } from 'node:crypto';
import { fromNodeHeaders } from 'better-auth/node';
import { isAPIError } from 'better-auth/api';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { auth } from '../../config/auth.js';
import { AppError } from '../../shared/errors/app-error.js';
import type {
  CreateOrganizationRequest,
  CreateInvitationRequest,
  InvitationResponse,
  CreateOrganizationResponse,
  ListOrganizationMembersQuery,
  ListOrganizationMembersResponse,
  OrganizationSettingsResponse,
  UpdateOrganizationSettingsRequest,
  ListOrganizationsQuery,
  ListOrganizationsResponse,
  OrganizationDetailResponse,
  OrganizationMemberResponse,
  TransferOwnershipRequest,
} from '@time-tracker/shared';
import {
  organizationCategoryColorsSchema,
  organizationTagColorsSchema,
  type OrganizationTagColors,
} from '@time-tracker/shared';
import {
  findGroupCategoryColors,
  findPersonalCategoryColors,
} from '../categories/category.repository.js';
import { normalizeTagName } from '../tags/tag-name.js';
import { findTags } from '../tags/tag.repository.js';
import type { RequestingUser } from '../../shared/auth/types.js';
import organizationMapper from './organization.mapper.js';
import organizationRepository from './organization.repository.js';

function respondToInvitation(
  request: Request,
  invitationId: string,
  action: 'accept' | 'reject',
): Promise<Response> {
  const headers = fromNodeHeaders(request.headers);
  headers.delete('content-length');
  headers.delete('transfer-encoding');
  headers.set('content-type', 'application/json');

  // Keep Better Auth's HTTP origin checks and session handling on the new routes.
  const url = new URL(`/api/auth/organization/${action}-invitation`, auth.options.baseURL);
  return auth.handler(
    new globalThis.Request(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ invitationId }),
    }),
  );
}

async function createInvitation(
  request: Request,
  organizationId: string,
  input: CreateInvitationRequest,
): Promise<InvitationResponse> {
  try {
    const invitation = await auth.api.createInvitation({
      headers: fromNodeHeaders(request.headers),
      body: { organizationId, email: input.email, role: 'member' },
    });
    return organizationMapper.toInvitationResponse(invitation);
  } catch (error) {
    if (isAPIError(error) && error.statusCode < 500) {
      throw new AppError('Pozvánku se nepodařilo odeslat', error.statusCode);
    }
    console.error(error);
    throw new AppError('Pozvánku se nepodařilo odeslat', 500);
  }
}

async function getPersonalTagColors(
  userId: string,
  names: readonly string[],
): Promise<OrganizationTagColors> {
  if (names.length === 0) return [];
  const selected = new Set(names);
  return organizationTagColorsSchema.parse(
    (await findTags({ userId }))
      .filter(({ name }) => selected.has(name))
      .map(({ name, color }) => ({ name, color })),
  );
}

function readMetadataColors<T>(
  metadata: string | null | undefined,
  key: 'tagColors' | 'categoryColors',
  schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } },
): T | undefined {
  if (!metadata) return undefined;
  try {
    const parsed = schema.safeParse(JSON.parse(metadata)?.[key]);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

async function createOrganization(
  request: Request,
  input: CreateOrganizationRequest,
): Promise<CreateOrganizationResponse> {
  if (!request.user) throw new AppError('Přihlaste se prosím znovu.', 401);
  const [personalTags, categoryRecords] = await Promise.all([
    input.tags.length ? findTags({ userId: request.user.id }) : [],
    input.categories.length ? findPersonalCategoryColors(request.user.id, input.categories) : [],
  ]);
  const categoryNames = [...new Set(input.categories)];
  const tagNamesByNormalizedName = new Map<string, string>();
  for (const name of input.tags) {
    const normalizedName = normalizeTagName(name);
    if (!tagNamesByNormalizedName.has(normalizedName))
      tagNamesByNormalizedName.set(normalizedName, name);
  }
  const tagNames = [...tagNamesByNormalizedName.values()];
  const colorsByCategory = new Map(
    categoryRecords.reverse().map(({ name, color }) => [name, color ?? 'green']),
  );
  const sourcesByName = new Map(personalTags.map((tag) => [tag.name, tag]));
  const categoryColors = organizationCategoryColorsSchema.parse(
    categoryNames.map((name) => ({ name, color: colorsByCategory.get(name) ?? 'gray' })),
  );
  const tagColors = organizationTagColorsSchema.parse(
    tagNames.map((name) => ({ name, color: sourcesByName.get(name)?.color ?? 'gray' })),
  );
  const groupTags = tagColors.map((tag) => ({
    ...tag,
    sourcePersonalTagId: sourcesByName.get(tag.name)?.id,
    normalizedName: normalizeTagName(tag.name),
    id: randomUUID(),
  }));
  const groupCategories = categoryColors.map(({ name, color }) => ({
    id: randomUUID(),
    name,
    color,
    icon: 'folder',
    useTags: false,
    tagIds: [],
  }));
  const inheritedTagIds = groupTags
    .filter(({ sourcePersonalTagId }) => sourcePersonalTagId)
    .map(({ id }) => id);
  const organization = await auth.api.createOrganization({
    headers: fromNodeHeaders(request.headers),
    body: {
      name: input.name,
      slug: randomUUID(),
      description: input.description,
      categories: categoryNames,
      tags: tagNames,
      metadata: { tagColors, categoryColors, inheritedTagIds },
    },
  });

  if (!organization) {
    throw new AppError('Skupinu se nepodařilo vytvořit', 500);
  }

  try {
    if (groupTags.length) {
      await organizationRepository.insertOrganizationTags(organization.id, groupTags);
    }
    if (groupCategories.length) {
      await organizationRepository.insertOrganizationCategories(organization.id, groupCategories);
    }
  } catch (error) {
    await deleteOrganization(request, organization.id);
    throw error;
  }

  return organizationMapper.toOrganizationResponse(organization);
}

async function listMembers(
  organizationId: string,
  query: ListOrganizationMembersQuery,
): Promise<ListOrganizationMembersResponse> {
  const where: Prisma.MemberWhereInput = {
    organizationId,
    ...(query.role && { role: query.role }),
    ...(query.search && {
      AND: query.search.split(/\s+/).map((term) => ({
        user: {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { surname: { contains: term, mode: 'insensitive' } },
            { email: { contains: term, mode: 'insensitive' } },
          ],
        },
      })),
    }),
  };
  const [organization, members, total] = await Promise.all([
    organizationRepository.findOrganizationById(organizationId),
    organizationRepository.findOrganizationMembers({
      where,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      order: query.sort === 'newest' ? 'desc' : 'asc',
    }),
    organizationRepository.countOrganizationMembers(where),
  ]);

  if (!organization) {
    throw new AppError('Organizace nebyla nalezena', 404);
  }

  return organizationMapper.toMembersResponse({
    organization,
    members,
    page: query.page,
    pageSize: query.pageSize,
    total,
  });
}

async function listOrganizations(
  request: Request,
  query: ListOrganizationsQuery,
): Promise<ListOrganizationsResponse> {
  const headers = fromNodeHeaders(request.headers);
  const session = await auth.api.getSession({ headers });

  if (!session?.user) {
    throw new AppError('Uživatel není přihlášen', 401);
  }

  const userId = session.user.id;

  const where: Prisma.MemberWhereInput = {
    userId,
    ...(query.role !== 'all' ? { role: query.role } : {}),
    ...(query.search
      ? {
          organization: {
            name: {
              contains: query.search,
              mode: 'insensitive',
            },
          },
        }
      : {}),
  };

  let orderBy: Prisma.MemberOrderByWithRelationInput;
  if (query.sort === 'name_asc') {
    orderBy = { organization: { name: 'asc' } };
  } else if (query.sort === 'name_desc') {
    orderBy = { organization: { name: 'desc' } };
  } else {
    orderBy = { createdAt: 'desc' };
  }

  const skip = (query.page - 1) * query.pageSize;
  const take = query.pageSize;

  const [members, total] = await Promise.all([
    organizationRepository.findUserOrganizations({
      where,
      orderBy,
      skip,
      take,
    }),
    organizationRepository.countUserOrganizations(where),
  ]);

  return organizationMapper.toListOrganizationsResponse({
    items: members,
    page: query.page,
    pageSize: query.pageSize,
    total,
  });
}

async function getSettings(
  request: Request,
  organizationId: string,
): Promise<OrganizationSettingsResponse> {
  const headers = fromNodeHeaders(request.headers);

  let memberRoleResult;
  try {
    memberRoleResult = await auth.api.getActiveMemberRole({
      headers,
      query: { organizationId },
    });
  } catch (error) {
    if (isAPIError(error) && error.statusCode < 500) {
      throw new AppError(error.message, error.statusCode);
    }
    throw error;
  }

  const organization = await organizationRepository.findOrganizationById(organizationId);

  if (!organization) {
    throw new AppError('Skupina nebyla nalezena', 404);
  }

  const owner = await organizationRepository.findOrganizationOwner(organizationId);

  if (!owner) {
    throw new AppError('Vlastník skupiny nebyl nalezen', 404);
  }

  return organizationMapper.toSettingsResponse({
    organization,
    owner,
    currentUserRole: memberRoleResult?.role ?? null,
  });
}

async function updateSettings(
  request: Request,
  organizationId: string,
  input: UpdateOrganizationSettingsRequest,
): Promise<OrganizationSettingsResponse> {
  const headers = fromNodeHeaders(request.headers);

  let memberRoleResult;
  try {
    memberRoleResult = await auth.api.getActiveMemberRole({
      headers,
      query: { organizationId },
    });
  } catch (error) {
    if (isAPIError(error) && error.statusCode < 500) {
      throw new AppError(error.message, error.statusCode);
    }
    throw error;
  }

  if (memberRoleResult?.role !== 'owner') {
    throw new AppError('K úpravě nastavení nemáte oprávnění', 403);
  }

  await organizationRepository.updateOrganizationSettings(organizationId, {
    name: input.name,
    description: input.description,
  });

  return getSettings(request, organizationId);
}

async function deleteOrganization(request: Request, organizationId: string): Promise<void> {
  try {
    await auth.api.deleteOrganization({
      headers: fromNodeHeaders(request.headers),
      body: { organizationId },
    });
  } catch (error) {
    if (isAPIError(error) && error.statusCode < 500) {
      throw new AppError(error.message, error.statusCode);
    }

    console.error(error);
    throw new AppError('Odstranění skupiny se nezdařilo. Zkuste to prosím znovu', 500);
  }
}

async function getOrganization(
  requestingUser: RequestingUser,
  organizationId: string,
): Promise<OrganizationDetailResponse> {
  const detail = await organizationRepository.findOrganizationDetailById(
    organizationId,
    requestingUser.id,
  );

  if (!detail) {
    throw new AppError('Skupina nebyla nalezena', 404);
  }

  if (!detail.currentUserRole && !requestingUser.roles.includes('admin')) {
    throw new AppError('Nemáte dostatečná oprávnění v této organizaci!', 403);
  }

  const [groupTags, groupCategories] = await Promise.all([
    findTags({ organizationId }),
    findGroupCategoryColors(organizationId),
  ]);
  const response = organizationMapper.toOrganizationDetailResponse(detail);
  const tagColors = groupTags.length
    ? organizationTagColorsSchema.parse(
        groupTags.map(({ name, color }) => ({ name, color: color ?? 'blue' })),
      )
    : (readMetadataColors(detail.organization.metadata, 'tagColors', organizationTagColorsSchema) ??
      (detail.owner ? await getPersonalTagColors(detail.owner.id, response.tags) : []));
  const savedCategoryColors = readMetadataColors(
    detail.organization.metadata,
    'categoryColors',
    organizationCategoryColorsSchema,
  );
  const categoryColors = organizationCategoryColorsSchema.parse(
    Array.from(
      new Map([
        ...(savedCategoryColors ?? []).map(({ name, color }) => [name, color] as const),
        ...groupCategories.reverse().map(({ name, color }) => [name, color ?? 'green'] as const),
      ]),
      ([name, color]) => ({ name, color }),
    ),
  );
  return {
    ...response,
    categories: [...new Set([...response.categories, ...groupCategories.map(({ name }) => name)])],
    tags: groupTags.length ? groupTags.map(({ name }) => name) : response.tags,
    ...(tagColors.length ? { tagColors } : {}),
    ...(categoryColors.length ? { categoryColors } : {}),
  };
}

async function transferOwnership(
  requestingUser: RequestingUser,
  organizationId: string,
  input: TransferOwnershipRequest,
): Promise<OrganizationMemberResponse> {
  const target = await organizationRepository.findMember(organizationId, input.memberId);
  if (!target) {
    throw new AppError('Vybraný člen nebyl ve skupině nalezen', 404);
  }
  if (target.userId === requestingUser.id) {
    throw new AppError('Vlastnictví nelze předat sám sobě', 400);
  }

  const newOwner = await organizationRepository.transferOwnership(
    organizationId,
    requestingUser.id,
    target.id,
  );
  if (!newOwner) {
    throw new AppError('Nemáte dostatečná oprávnění v této organizaci!', 403);
  }

  return organizationMapper.toMemberResponse(newOwner);
}

const organizationService = {
  createInvitation,
  respondToInvitation,
  createOrganization,
  getOrganization,
  listMembers,
  listOrganizations,
  getSettings,
  updateSettings,
  deleteOrganization,
  transferOwnership,
};

export default organizationService;
