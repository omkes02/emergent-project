import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { availabilityController } from './availability.controller.js';
import { checkAvailabilitySchema } from './availability.validator.js';

const router = Router();

router.get('/check', validate(checkAvailabilitySchema), availabilityController.checkAvailability);

export default router;
