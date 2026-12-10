import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { availabilityController } from '../availability/availability.controller.js';
import { upsertInventorySchema } from '../availability/availability.validator.js';
import { roomsController } from './rooms.controller.js';
import { toggleRoomStatusSchema, updateRoomTypeSchema } from './rooms.validator.js';

const router = Router();

router.patch(
  '/:roomTypeId',
  authenticate,
  requireRole('HOTEL_MANAGER', 'ADMIN'),
  validate(updateRoomTypeSchema),
  roomsController.updateRoomType
);

router.patch(
  '/:roomTypeId/status',
  authenticate,
  requireRole('HOTEL_MANAGER', 'ADMIN'),
  validate(toggleRoomStatusSchema),
  roomsController.toggleRoomStatus
);

router.put(
  '/:roomTypeId/inventory',
  authenticate,
  requireRole('HOTEL_MANAGER', 'ADMIN'),
  validate(upsertInventorySchema),
  availabilityController.upsertInventory
);

export default router;
