import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendPaginated, sendSuccess } from '../../utils/response.js';
import { managerService } from './manager.service.js';

export const managerController = {
  listHotels: asyncHandler(async (req, res) => {
    const hotels = await managerService.listHotels(req.user.id);
    return sendSuccess(res, hotels);
  }),

  listBookings: asyncHandler(async (req, res) => {
    const result = await managerService.listBookings(req.user.id, req.validated.query);
    return sendPaginated(res, result.items, result.pagination);
  }),

  updateBookingStatus: asyncHandler(async (req, res) => {
    const updated = await managerService.updateBookingStatus(
      req.validated.params.bookingId,
      req.user.id,
      req.body.status
    );
    return sendSuccess(res, updated);
  }),

  getAnalytics: asyncHandler(async (req, res) => {
    const analytics = await managerService.getAnalytics(req.user.id, req.validated.query);
    return sendSuccess(res, analytics);
  })
};
