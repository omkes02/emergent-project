import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { paymentsController } from './payments.controller.js';
import {
  initiatePaymentSchema,
  paymentIdParamSchema,
  verifyPaymentSchema
} from './payments.validator.js';

const router = Router();

router.use(authenticate);

router.post('/initiate', requireRole('CUSTOMER'), validate(initiatePaymentSchema), paymentsController.initiate);
router.post('/:paymentId/verify', requireRole('CUSTOMER'), validate(verifyPaymentSchema), paymentsController.verify);
router.get('/:paymentId', requireRole('CUSTOMER', 'ADMIN'), validate(paymentIdParamSchema), paymentsController.getById);

export default router;
