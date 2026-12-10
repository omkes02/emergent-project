import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendPaginated, sendSuccess } from '../../utils/response.js';
import { adminService } from './admin.service.js';

export const adminController = {
  listUsers: asyncHandler(async (req, res) => {
    const result = await adminService.listUsers(req.validated.query);
    return sendPaginated(res, result.items, result.pagination);
  }),

  updateUser: asyncHandler(async (req, res) => {
    const updated = await adminService.updateUser(req.validated.params.userId, req.user.id, req.body);
    return sendSuccess(res, updated);
  }),

  listHotels: asyncHandler(async (req, res) => {
    const result = await adminService.listHotels(req.validated.query);
    return sendPaginated(res, result.items, result.pagination);
  }),

  updateHotelStatus: asyncHandler(async (req, res) => {
    const updated = await adminService.updateHotelStatus(
      req.validated.params.hotelId,
      req.body.status
    );
    return sendSuccess(res, updated);
  }),

  listBookings: asyncHandler(async (req, res) => {
    const result = await adminService.listBookings(req.validated.query);
    return sendPaginated(res, result.items, result.pagination);
  }),

  listPayments: asyncHandler(async (req, res) => {
    const result = await adminService.listPayments(req.validated.query);
    return sendPaginated(res, result.items, result.pagination);
  }),

  getAnalytics: asyncHandler(async (_req, res) => {
    const analytics = await adminService.getAnalytics();
    return sendSuccess(res, analytics);
  })
};
