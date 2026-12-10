import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { managerController } from './manager.controller.js';
import {
  managerAnalyticsQuerySchema,
  managerBookingsQuerySchema,
  managerUpdateBookingStatusSchema
} from './manager.validator.js';

const router = Router();

router.use(authenticate, requireRole('HOTEL_MANAGER'));

router.get('/hotels', managerController.listHotels);
router.get('/bookings', validate(managerBookingsQuerySchema), managerController.listBookings);
router.patch(
  '/bookings/:bookingId/status',
  validate(managerUpdateBookingStatusSchema),
  managerController.updateBookingStatus
);
router.get('/analytics', validate(managerAnalyticsQuerySchema), managerController.getAnalytics);

export default router;
