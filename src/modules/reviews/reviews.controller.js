import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendPaginated, sendSuccess } from '../../utils/response.js';
import { reviewsService } from './reviews.service.js';

export const reviewsController = {
  listByHotel: asyncHandler(async (req, res) => {
    const result = await reviewsService.listByHotel(
      req.validated.params.hotelId,
      req.validated.query
    );
    return sendPaginated(res, result.items, result.pagination);
  }),

  createReview: asyncHandler(async (req, res) => {
    const review = await reviewsService.createReview(
      req.validated.params.bookingId,
      req.user.id,
      req.body
    );
    return sendSuccess(res, review, 201);
  }),

  deleteReview: asyncHandler(async (req, res) => {
    await reviewsService.deleteReview(req.validated.params.reviewId, req.user);
    return sendSuccess(res, { message: 'Review deleted successfully.' });
  })
};
