import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { reviewsController } from '../reviews/reviews.controller.js';
import { createReviewSchema } from '../reviews/reviews.validator.js';
import { bookingsController } from './bookings.controller.js';
import {
  bookingIdParamSchema,
  cancelBookingSchema,
  createBookingSchema,
  listBookingsSchema
} from './bookings.validator.js';

const router = Router();

router.use(authenticate);

router.post('/', requireRole('CUSTOMER'), validate(createBookingSchema), bookingsController.createBooking);
router.get('/', requireRole('CUSTOMER'), validate(listBookingsSchema), bookingsController.listMyBookings);
router.get('/:bookingId', validate(bookingIdParamSchema), bookingsController.getBookingById);
router.post('/:bookingId/cancel', validate(cancelBookingSchema), bookingsController.cancelBooking);
router.post('/:bookingId/reviews', requireRole('CUSTOMER'), validate(createReviewSchema), reviewsController.createReview);

export default router;
