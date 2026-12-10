import { prisma } from '../../config/db.js';

export const authRepository = {
  findUserByEmail(email) {
    return prisma.user.findUnique({
      where: { email }
    });
  },

  findSafeUserById(id) {
    return prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true
      }
    });
  },

  createCustomer(data) {
    return prisma.user.create({
      data: {
        email: data.email,
        passwordHash: data.passwordHash,
        fullName: data.fullName,
        phone: data.phone ?? null,
        role: 'CUSTOMER'
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true
      }
    });
  },

  createRefreshToken(data) {
    return prisma.refreshToken.create({ data });
  },

  findRefreshTokenByHash(tokenHash) {
    return prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            isActive: true
          }
        }
      }
    });
  },

  revokeTokenFamily(familyId) {
    return prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
  },

  rotateRefreshToken({ oldTokenId, userId, familyId, newTokenHash, expiresAt, userAgent, ipAddress }) {
    return prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId,
          familyId,
          tokenHash: newTokenHash,
          expiresAt,
          userAgent,
          ipAddress
        }
      });

      await tx.refreshToken.update({
        where: { id: oldTokenId },
        data: {
          revokedAt: new Date(),
          replacedById: created.id
        }
      });

      return created;
    });
  }
};
