import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { roomsService } from './rooms.service.js';

export const roomsController = {
  listByHotel: asyncHandler(async (req, res) => {
    const rooms = await roomsService.listByHotel(req.validated.params.hotelId, req.user ?? null);
    return sendSuccess(res, rooms);
  }),

  createRoomType: asyncHandler(async (req, res) => {
    const room = await roomsService.createRoomType(
      req.validated.params.hotelId,
      req.user,
      req.body
    );
    return sendSuccess(res, room, 201);
  }),

  updateRoomType: asyncHandler(async (req, res) => {
    const room = await roomsService.updateRoomType(
      req.validated.params.roomTypeId,
      req.user,
      req.body
    );
    return sendSuccess(res, room);
  }),

  toggleRoomStatus: asyncHandler(async (req, res) => {
    const room = await roomsService.toggleRoomStatus(
      req.validated.params.roomTypeId,
      req.user,
      req.body.isActive
    );
    return sendSuccess(res, room);
  })
};
