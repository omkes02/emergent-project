import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendPaginated, sendSuccess } from '../../utils/response.js';
import { hotelsService } from './hotels.service.js';

export const hotelsController = {
  listAmenities: asyncHandler(async (_req, res) => {
    const amenities = await hotelsService.listAmenities();
    return sendSuccess(res, amenities);
  }),

  searchHotels: asyncHandler(async (req, res) => {
    const result = await hotelsService.searchHotels(req.validated.query);
    return sendPaginated(res, result.items, result.pagination);
  }),

  getHotelDetails: asyncHandler(async (req, res) => {
    const hotel = await hotelsService.getHotelDetails(
      req.validated.params.hotelId,
      req.validated.query,
      req.user ?? null
    );
    return sendSuccess(res, hotel);
  }),

  createHotel: asyncHandler(async (req, res) => {
    const hotel = await hotelsService.createHotel(req.user, req.body);
    return sendSuccess(res, hotel, 201);
  }),

  updateHotel: asyncHandler(async (req, res) => {
    const hotel = await hotelsService.updateHotel(req.validated.params.hotelId, req.user, req.body);
    return sendSuccess(res, hotel);
  })
};
