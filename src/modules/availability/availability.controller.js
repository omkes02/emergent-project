import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { availabilityService } from './availability.service.js';

export const availabilityController = {
  checkAvailability: asyncHandler(async (req, res) => {
    const result = await availabilityService.checkAvailability(req.validated.query);
    return sendSuccess(res, result);
  }),

  upsertInventory: asyncHandler(async (req, res) => {
    const rows = await availabilityService.upsertInventory(
      req.validated.params.roomTypeId,
      req.user,
      req.body
    );
    return sendSuccess(res, rows);
  })
};
