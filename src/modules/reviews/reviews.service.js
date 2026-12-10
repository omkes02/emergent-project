import { AppError } from '../../utils/AppError.js';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination.js';
import { reviewsRepository } from './reviews.repository.js';

export const reviewsService = {
  async listByHotel(hotelId, query) {
    const hotel = await reviewsRepository.findHotelById(hotelId);
    if (!hotel || hotel.status !== 'ACTIVE') {
      throw new AppError(404, 'HOTEL_NOT_FOUND', 'Hotel not found.');
    }

    const { page, limit, skip } = parsePagination(query);
    const [totalItems, rows] = await reviewsRepository.listByHotel(hotelId, {
      sortBy: query.sortBy,
      skip,
      limit
    });

    return {
      items: rows.map((r) => ({
        id: r.id,
        hotelId: r.hotelId,
        bookingId: r.bookingId,
        rating: r.rating,
        title: r.title,
        comment: r.comment,
        author: r.user,
        createdAt: r.createdAt
      })),
      pagination: buildPaginationMeta({ page, limit, totalItems })
    };
  },

  async createReview(bookingId, userId, dto) {
    const booking = await reviewsRepository.findBookingWithReview(bookingId);
    if (!booking) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }
    if (booking.userId !== userId) {
      throw new AppError(403, 'NOT_BOOKING_OWNER', 'You can only review your own completed bookings.');
    }
    if (booking.status !== 'COMPLETED') {
      throw new AppError(409, 'STAY_NOT_COMPLETED', 'Reviews can only be submitted after stay completion.');
    }
    if (booking.review) {
      throw new AppError(409, 'REVIEW_ALREADY_EXISTS', 'A review has already been submitted for this booking.');
    }

    const review = await reviewsRepository.createReviewAndUpdateHotel({
      bookingId,
      userId,
      hotelId: booking.hotelId,
      rating: dto.rating,
      title: dto.title,
      comment: dto.comment
    });

    return {
      id: review.id,
      hotelId: review.hotelId,
      bookingId: review.bookingId,
      rating: review.rating,
      title: review.title,
      comment: review.comment,
      author: review.user,
      createdAt: review.createdAt
    };
  },

  async deleteReview(reviewId, actor) {
    const review = await reviewsRepository.findById(reviewId);
    if (!review) {
      throw new AppError(404, 'REVIEW_NOT_FOUND', 'Review not found.');
    }
    if (actor.role !== 'ADMIN' && review.userId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to delete this review.');
    }

    await reviewsRepository.hideOrDeleteReview(reviewId, review.hotelId);
  }
};
