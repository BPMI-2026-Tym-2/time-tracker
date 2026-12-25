import { isAPIError } from 'better-auth/api';
import { auth } from '../../config/auth.js';
import type {
  ChangePasswordRequest,
  DeleteUserResponse,
  UpdateProfileRequest,
  UserProfile,
} from '@time-tracker/shared';
import type { RequestingUser } from '../../shared/auth/types.js';
import { AppError } from '../../shared/errors/app-error.js';
import { toUserProfile } from './user.mapper.js';
import userRepository from './user.repository.js';

export type UserService = {
  getProfile: (userId: string) => Promise<UserProfile>;
  updateProfile: (userId: string, data: UpdateProfileRequest) => Promise<UserProfile>;
  changePassword: (userId: string, headers: Headers, data: ChangePasswordRequest) => Promise<void>;
  deleteUser: (requestingUser: RequestingUser, userId: string) => Promise<DeleteUserResponse>;
};

async function getProfile(userId: string): Promise<UserProfile> {
  const user = await userRepository.findUserById(userId);

  if (!user) {
    throw new AppError('Údaje profilu se nepodařilo načíst.', 404);
  }

  return toUserProfile(user);
}

async function updateProfile(userId: string, data: UpdateProfileRequest): Promise<UserProfile> {
  const user = await userRepository.updateProfile(userId, data);

  if (!user) {
    throw new AppError('Uživatelský profil nebyl nalezen.', 404);
  }

  return toUserProfile(user);
}

// Stejný limit jako u HTTP endpointu Better Auth (3 pokusy za 10 s), zde podle účtu.
const passwordChanges = new Map<string, { pending: boolean; attempts: number }>();

async function changePassword(
  userId: string,
  headers: Headers,
  { currentPassword, newPassword }: ChangePasswordRequest,
): Promise<void> {
  const state = passwordChanges.get(userId) ?? { pending: false, attempts: 0 };
  if (state.pending || state.attempts >= 3) {
    throw new AppError('Zkuste změnu hesla znovu za chvíli.', 429);
  }

  state.pending = true;
  state.attempts++;
  passwordChanges.set(userId, state);
  try {
    await auth.api.changePassword({ headers, body: { currentPassword, newPassword } });
  } catch (error) {
    if (!isAPIError(error)) throw error;
    if (error.body?.code === 'INVALID_PASSWORD') {
      throw new AppError('Vámi uvedené současné heslo je nesprávné.', 400);
    }
    if (error.body?.code === 'CREDENTIAL_ACCOUNT_NOT_FOUND') {
      throw new AppError('Tento účet nemá nastavené heslo.', 400);
    }
    throw error;
  } finally {
    state.pending = false;
    setTimeout(() => {
      if (--state.attempts === 0) passwordChanges.delete(userId);
    }, 10_000).unref();
  }
}

// odstranit muze sam uživatel, cizí účet jen super admin
async function deleteUser(
  requestingUser: RequestingUser,
  userId: string,
): Promise<DeleteUserResponse> {
  if (requestingUser.id !== userId && !requestingUser.roles.includes('admin')) {
    throw new AppError('Účet může odstranit pouze jeho vlastník', 403);
  }

  try {
    await userRepository.deleteUser(userId, (user) => {
      if (!user) {
        throw new AppError('User not found', 404);
      }
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    console.error('User deletion failed', error);
    throw new AppError('Odstranění účtu se nezdařilo. Zkuste to prosím znovu', 500);
  }

  return {
    message: requestingUser.id === userId ? 'Váš účet byl odstraněn' : 'Účet byl odstraněn.',
  };
}

const userService: UserService = {
  getProfile,
  updateProfile,
  changePassword,
  deleteUser,
};

export default userService;
