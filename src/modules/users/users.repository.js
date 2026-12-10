import { prisma } from '../../config/db.js';

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true
};

export const usersRepository = {
  findProfileById(id) {
    return prisma.user.findUnique({
      where: { id },
      select: SAFE_USER_SELECT
    });
  },

  findUserWithPasswordById(id) {
    return prisma.user.findUnique({
      where: { id },
      select: { id: true, passwordHash: true, isActive: true }
    });
  },

  updateProfile(id, data) {
    return prisma.user.update({
      where: { id },
      data,
      select: SAFE_USER_SELECT
    });
  },

  updatePasswordAndRevokeSessions(userId, newPasswordHash) {
    return prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: newPasswordHash }
      });

      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
    });
  }
};
