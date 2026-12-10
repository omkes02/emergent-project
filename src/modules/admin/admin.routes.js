import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { adminController } from './admin.controller.js';
import {
  adminListBookingsSchema,
  adminListHotelsSchema,
  adminListPaymentsSchema,
  adminListUsersSchema,
  adminUpdateHotelStatusSchema,
  adminUpdateUserSchema
} from './admin.validator.js';

const router = Router();

router.use(authenticate, requireRole('ADMIN'));

router.get('/users', validate(adminListUsersSchema), adminController.listUsers);
router.patch('/users/:userId', validate(adminUpdateUserSchema), adminController.updateUser);
router.get('/hotels', validate(adminListHotelsSchema), adminController.listHotels);
router.patch('/hotels/:hotelId/status', validate(adminUpdateHotelStatusSchema), adminController.updateHotelStatus);
router.get('/bookings', validate(adminListBookingsSchema), adminController.listBookings);
router.get('/payments', validate(adminListPaymentsSchema), adminController.listPayments);
router.get('/analytics', adminController.getAnalytics);

export default router;
