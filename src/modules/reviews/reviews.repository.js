import { prisma } from '../../config/db.js';

async function recalculateHotelRatingTx(tx, hotelId) {
  const agg = await tx.review.aggregate({
    where: { hotelId, isVisible: true },
    _avg: { rating: true },
    _count: { _all: true }
  });

  await tx.hotel.update({
    where: { id: hotelId },
    data: {
      avgRating: agg._avg.rating ? Number(agg._avg.rating).toFixed(2) : '0.00',
      reviewCount: agg._count._all
    }
  });
}

export const reviewsRepository = {
  findHotelById(hotelId) {
    return prisma.hotel.findUnique({ where: { id: hotelId }, select: { id: true, status: true } });
  },

  listByHotel(hotelId, { sortBy, skip, limit }) {
    const where = { hotelId, isVisible: true };
    const orderBy =
      sortBy === 'rating_desc' ? [{ rating: 'desc' }, { createdAt: 'desc' }] : [{ createdAt: 'desc' }];

    return prisma.$transaction([
      prisma.review.count({ where }),
      prisma.review.findMany({
        where,
        include: {
          user: { select: { id: true, fullName: true } }
        },
        orderBy,
        skip,
        take: limit
      })
    ]);
  },

  findBookingWithReview(bookingId) {
    return prisma.booking.findUnique({
      where: { id: bookingId },
      include: { review: { select: { id: true } } }
    });
  },

  createReviewAndUpdateHotel({ bookingId, userId, hotelId, rating, title, comment }) {
    return prisma.$transaction(async (tx) => {
      const review = await tx.review.create({
        data: {
          bookingId,
          userId,
          hotelId,
          rating,
          title: title ?? null,
          comment: comment ?? null
        },
        include: {
          user: { select: { id: true, fullName: true } }
        }
      });

      await recalculateHotelRatingTx(tx, hotelId);
      return review;
    });
  },

  findById(reviewId) {
    return prisma.review.findUnique({ where: { id: reviewId } });
  },

  hideOrDeleteReview(reviewId, hotelId) {
    return prisma.$transaction(async (tx) => {
      await tx.review.delete({ where: { id: reviewId } });
      await recalculateHotelRatingTx(tx, hotelId);
    });
  }
};
