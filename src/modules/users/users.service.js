import argon2 from 'argon2';
import { AppError } from '../../utils/AppError.js';
import { authService } from '../auth/auth.service.js';
import { usersRepository } from './users.repository.js';

export const usersService = {
  async getProfile(userId) {
    const profile = await usersRepository.findProfileById(userId);
    if (!profile) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User profile not found.');
    }
    return profile;
  },

  async updateProfile(userId, dto) {
    const updateData = {};
    if (dto.fullName !== undefined) updateData.fullName = dto.fullName;
    if (dto.phone !== undefined) updateData.phone = dto.phone;
    return usersRepository.updateProfile(userId, updateData);
  },

  async changePassword(userId, dto) {
    const user = await usersRepository.findUserWithPasswordById(userId);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }

    const matches = await argon2.verify(user.passwordHash, dto.currentPassword);
    if (!matches) {
      throw new AppError(401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
    }

    const newHash = await authService.hashPassword(dto.newPassword);
    await usersRepository.updatePasswordAndRevokeSessions(userId, newHash);
  }
};
