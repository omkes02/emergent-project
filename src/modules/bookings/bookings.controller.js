import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendPaginated, sendSuccess } from '../../utils/response.js';
import { bookingsService } from './bookings.service.js';

export const bookingsController = {
  createBooking: asyncHandler(async (req, res) => {
    const idempotencyKey = req.headers['idempotency-key'];
    const { booking, isReplay } = await bookingsService.createBooking(
      req.user.id,
      req.body,
      typeof idempotencyKey === 'string' ? idempotencyKey : null
    );
    return sendSuccess(res, booking, isReplay ? 200 : 201, isReplay ? { idempotentReplay: true } : {});
  }),

  listMyBookings: asyncHandler(async (req, res) => {
    const result = await bookingsService.listMyBookings(req.user.id, req.validated.query);
    return sendPaginated(res, result.items, result.pagination);
  }),

  getBookingById: asyncHandler(async (req, res) => {
    const booking = await bookingsService.getBookingById(req.validated.params.bookingId, req.user);
    return sendSuccess(res, booking);
  }),

  cancelBooking: asyncHandler(async (req, res) => {
    const result = await bookingsService.cancelBooking(
      req.validated.params.bookingId,
      req.user,
      req.body?.reason
    );
    return sendSuccess(res, result);
  })
};
