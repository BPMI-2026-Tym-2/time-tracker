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
  changePassword: (headers: Headers, data: ChangePasswordRequest) => Promise<void>;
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

async function changePassword(
  headers: Headers,
  { currentPassword, newPassword }: ChangePasswordRequest,
): Promise<void> {
  try {
    await auth.api.changePassword({ headers, body: { currentPassword, newPassword } });
  } catch (error) {
    if (isAPIError(error) && error.body?.code === 'INVALID_PASSWORD') {
      throw new AppError('Zadané heslo není správné.', 400);
    }
    throw error;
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
