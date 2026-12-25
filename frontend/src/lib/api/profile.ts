import { userSchema, type UpdateProfileRequest, type UserProfile } from '@time-tracker/shared';
import { publicEnv } from '@/lib/env';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseProfile(value: unknown): UserProfile {
  const result = userSchema.profileResponse.safeParse(value);

  if (!result.success) {
    throw new Error('Backend returned an invalid profile response.');
  }

  return result.data;
}

async function requestProfile(options: RequestInit): Promise<UserProfile> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;

  if (!apiUrl) {
    throw new Error('NEXT_PUBLIC_API_URL is not configured.');
  }

  const response = await fetch(`${apiUrl.replace(/\/+$/, '')}/api/users/profile`, {
    ...options,
    credentials: 'include',
  });

  if (!response.ok) {
    const body = await response.text();
    let payload: unknown;

    if (body) {
      try {
        payload = JSON.parse(body) as unknown;
      } catch (error) {
        if (!(error instanceof SyntaxError)) {
          throw error;
        }
      }
    }

    const message =
      isRecord(payload) && typeof payload.error === 'string'
        ? payload.error
        : `Profile request failed with status ${response.status}.`;

    throw new Error(message);
  }

  const payload: unknown = await response.json();
  return parseProfile(payload);
}

export function getProfile(signal: AbortSignal): Promise<UserProfile> {
  return requestProfile({ signal });
}

export function saveProfile(profile: UpdateProfileRequest): Promise<UserProfile> {
  return requestProfile({
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
}

export type PasswordFieldName = 'currentPassword' | 'newPassword' | 'confirmPassword';

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

export const wrongCurrentPasswordMessage = 'Vámi uvedené současné heslo je nesprávné.';
export const passwordMismatchMessage = 'Vámi nově zadaná hesla se neshodují.';
export const changePasswordErrorMessage =
  'Změnu hesla se nepodařilo uložit. Zkuste to prosím znovu.';

export class ChangePasswordApiError extends Error {
  constructor(
    message: string,
    public field?: PasswordFieldName,
  ) {
    super(message);
    this.name = 'ChangePasswordApiError';
  }
}

function isPasswordFieldName(value: unknown): value is PasswordFieldName {
  return value === 'currentPassword' || value === 'newPassword' || value === 'confirmPassword';
}

export async function changePassword(input: ChangePasswordInput): Promise<{ message: string }> {
  const url = `${publicEnv.apiUrl.replace(/\/+$/, '')}/api/users/password`;
  const response = await fetch(url, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }).catch(() => {
    throw new ChangePasswordApiError(changePasswordErrorMessage);
  });

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    if (isRecord(payload) && Array.isArray(payload.details)) {
      for (const issue of payload.details) {
        if (isRecord(issue) && typeof issue.message === 'string' && issue.message.trim()) {
          const firstPath = Array.isArray(issue.path) ? issue.path[0] : undefined;
          throw new ChangePasswordApiError(
            issue.message.trim(),
            isPasswordFieldName(firstPath) ? firstPath : undefined,
          );
        }
      }
    }

    const message =
      isRecord(payload) && typeof payload.error === 'string' ? payload.error.trim() : '';

    if (response.status < 500 && message) {
      throw new ChangePasswordApiError(
        message,
        message === wrongCurrentPasswordMessage ? 'currentPassword' : undefined,
      );
    }

    throw new ChangePasswordApiError(changePasswordErrorMessage);
  }

  const successMessage =
    isRecord(payload) && typeof payload.message === 'string' && payload.message.trim()
      ? payload.message.trim()
      : 'Heslo bylo úspěšně změněno.';

  return { message: successMessage };
}
