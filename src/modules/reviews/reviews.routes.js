import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { reviewsController } from './reviews.controller.js';
import { reviewIdParamSchema } from './reviews.validator.js';

const router = Router();

router.delete(
  '/:reviewId',
  authenticate,
  requireRole('CUSTOMER', 'ADMIN'),
  validate(reviewIdParamSchema),
  reviewsController.deleteReview
);

export default router;
