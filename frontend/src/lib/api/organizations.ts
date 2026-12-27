import {
  organizationSchema,
  type CreateOrganizationRequest,
  type CreateOrganizationResponse,
  type OrganizationDetailResponse,
  type ListOrganizationMembersQuery,
  type ListOrganizationMembersResponse,
  type ListOrganizationsQuery,
  type ListOrganizationsResponse,
  type OrganizationSettingsResponse,
  type UpdateOrganizationSettingsRequest,
} from '@time-tracker/shared';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export class ApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const errorBody = await response.json();
    if (typeof errorBody?.error?.message === 'string') {
      return errorBody.error.message;
    }
    if (typeof errorBody?.error === 'string') return errorBody.error;
    if (typeof errorBody?.message === 'string') {
      return errorBody.message;
    }
  } catch {
    // ignore
  }
  return response.statusText || `Požadavek selhal s kódem ${response.status}`;
}

export async function fetchOrganizations(
  query: Partial<ListOrganizationsQuery> = {},
): Promise<ListOrganizationsResponse> {
  const searchParams = new URLSearchParams();
  if (query.search) searchParams.set('search', query.search);
  if (query.role && query.role !== 'all') searchParams.set('role', query.role);
  if (query.sort && query.sort !== 'default') searchParams.set('sort', query.sort);
  if (query.page) searchParams.set('page', String(query.page));
  if (query.pageSize) searchParams.set('pageSize', String(query.pageSize));

  const queryString = searchParams.toString();
  const url = `${API_BASE_URL}/api/organizations${queryString ? `?${queryString}` : ''}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
    },
    credentials: 'include',
  });

  if (!response.ok) {
    const message = await extractErrorMessage(response);
    throw new ApiError(message, response.status);
  }

  const json = await response.json();
  return organizationSchema.listOrganizationsResponse.parse(json.data ?? json);
}

export async function fetchAllOrganizations() {
  const firstPage = await fetchOrganizations({ page: 1, pageSize: 100 });
  if (firstPage.pageInfo.totalPages <= 1) return firstPage.items;

  const remainingPages = await Promise.all(
    Array.from({ length: firstPage.pageInfo.totalPages - 1 }, (_, index) =>
      fetchOrganizations({ page: index + 2, pageSize: 100 }),
    ),
  );
  return [firstPage, ...remainingPages].flatMap(({ items }) => items);
}

export async function listOwnedOrganizations(): Promise<{ id: string; name: string }[]> {
  const groups: { id: string; name: string }[] = [];
  for (let page = 1; ; page += 1) {
    const result = await fetchOrganizations({
      page,
      pageSize: 100,
      role: 'owner',
      sort: 'name_asc',
    });
    groups.push(...result.items.map(({ id, name }) => ({ id, name })));
    if (page >= result.pageInfo.totalPages) return groups;
  }
}

export async function fetchOrganizationSettings(
  organizationId: string,
): Promise<OrganizationSettingsResponse> {
  const response = await fetch(`${API_BASE_URL}/api/organizations/${organizationId}/settings`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
    },
    credentials: 'include',
  });

  if (!response.ok) {
    const message = await extractErrorMessage(response);
    throw new ApiError(message, response.status);
  }

  const json = await response.json();
  return organizationSchema.organizationSettingsResponse.parse(json.data ?? json);
}

export async function updateOrganizationSettings(
  organizationId: string,
  body: UpdateOrganizationSettingsRequest,
): Promise<OrganizationSettingsResponse> {
  const response = await fetch(`${API_BASE_URL}/api/organizations/${organizationId}/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    credentials: 'include',
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const message = await extractErrorMessage(response);
    throw new ApiError(message, response.status);
  }

  const json = await response.json();
  return organizationSchema.organizationSettingsResponse.parse(json.data ?? json);
}

export async function deleteOrganization(organizationId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/organizations/${organizationId}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    const message = await extractErrorMessage(response);
    throw new ApiError(message, response.status);
  }
}

export async function transferOrganizationOwnership(
  organizationId: string,
  memberId: string,
): Promise<void> {
  const response = await fetch(
    `${API_BASE_URL}/api/organizations/${encodeURIComponent(organizationId)}/ownership-transfer`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ memberId }),
    },
  );

  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }
}

export async function getOrganization(organizationId: string): Promise<OrganizationDetailResponse> {
  const response = await fetch(
    `${API_BASE_URL}/api/organizations/${encodeURIComponent(organizationId)}`,
    { method: 'GET', credentials: 'include' },
  );

  if (!response.ok) {
    const message = await extractErrorMessage(response);
    throw new ApiError(message, response.status);
  }

  const json = await response.json();
  return organizationSchema.organizationDetailResponse.parse(json.data ?? json);
}

export async function createOrganization(
  input: CreateOrganizationRequest,
): Promise<CreateOrganizationResponse> {
  const response = await fetch(`${API_BASE_URL}/api/organizations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    credentials: 'include',
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    const message = await extractErrorMessage(response);
    throw new ApiError(message, response.status);
  }

  const json = await response.json();
  return organizationSchema.createOrganizationResponse.parse(json.data ?? json);
}

export async function fetchOrganizationMembers(
  organizationId: string,
  query: ListOrganizationMembersQuery,
  signal: AbortSignal,
): Promise<ListOrganizationMembersResponse> {
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  });
  if (query.search) params.set('search', query.search);
  if (query.role) params.set('role', query.role);
  if (query.sort) params.set('sort', query.sort);

  const response = await fetch(
    `${API_BASE_URL}/api/organizations/${encodeURIComponent(organizationId)}/members?${params}`,
    { credentials: 'include', signal },
  );
  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }

  return organizationSchema.listMembersResponse.parse(await response.json());
}
