import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { REFRESH_COOKIE_NAME } from '../auth/auth.controller.js';
import { env } from '../../config/env.js';
import { usersService } from './users.service.js';

export const usersController = {
  getProfile: asyncHandler(async (req, res) => {
    const profile = await usersService.getProfile(req.user.id);
    return sendSuccess(res, profile);
  }),

  updateProfile: asyncHandler(async (req, res) => {
    const updated = await usersService.updateProfile(req.user.id, req.body);
    return sendSuccess(res, updated);
  }),

  changePassword: asyncHandler(async (req, res) => {
    await usersService.changePassword(req.user.id, req.body);
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: env.isProduction,
      sameSite: env.isProduction ? 'none' : 'lax',
      path: '/api/v1/auth'
    });
    return sendSuccess(res, { message: 'Password updated and all active sessions revoked.' });
  })
};
