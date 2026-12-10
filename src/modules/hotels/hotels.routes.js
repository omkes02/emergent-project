import { Router } from 'express';
import { authenticate, optionalAuthenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { reviewsController } from '../reviews/reviews.controller.js';
import { listHotelReviewsSchema } from '../reviews/reviews.validator.js';
import { roomsController } from '../rooms/rooms.controller.js';
import { createRoomTypeSchema, listRoomsSchema } from '../rooms/rooms.validator.js';
import { hotelsController } from './hotels.controller.js';
import {
  createHotelSchema,
  getHotelDetailsSchema,
  searchHotelsSchema,
  updateHotelSchema
} from './hotels.validator.js';

const router = Router();

router.get('/', validate(searchHotelsSchema), hotelsController.searchHotels);
router.get('/:hotelId', optionalAuthenticate, validate(getHotelDetailsSchema), hotelsController.getHotelDetails);
router.post('/', authenticate, requireRole('HOTEL_MANAGER', 'ADMIN'), validate(createHotelSchema), hotelsController.createHotel);
router.patch('/:hotelId', authenticate, requireRole('HOTEL_MANAGER', 'ADMIN'), validate(updateHotelSchema), hotelsController.updateHotel);

// Nested room routes under /api/v1/hotels/:hotelId/rooms
router.get('/:hotelId/rooms', optionalAuthenticate, validate(listRoomsSchema), roomsController.listByHotel);
router.post(
  '/:hotelId/rooms',
  authenticate,
  requireRole('HOTEL_MANAGER', 'ADMIN'),
  validate(createRoomTypeSchema),
  roomsController.createRoomType
);

router.get('/:hotelId/reviews', validate(listHotelReviewsSchema), reviewsController.listByHotel);

export default router;
