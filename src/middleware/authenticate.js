import jwt from 'jsonwebtoken';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const authenticate = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AppError(401, 'UNAUTHORIZED', 'Missing or invalid Authorization Bearer header.');
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Access token is required.');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256']
    });
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired.');
    }
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid access token.');
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      isActive: true
    }
  });

  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Account no longer exists.');
  }

  if (!user.isActive) {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been deactivated.');
  }

  req.user = user;
  next();
});

export const optionalAuthenticate = (req, res, next) => {
  if (!req.headers.authorization) {
    return next();
  }
  return authenticate(req, res, next);
};
