import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { paymentsService } from './payments.service.js';

export const paymentsController = {
  initiate: asyncHandler(async (req, res) => {
    const idempotencyKey = req.headers['idempotency-key'];
    const { payment, isReplay } = await paymentsService.initiatePayment(
      req.user.id,
      req.body,
      typeof idempotencyKey === 'string' ? idempotencyKey : null
    );
    return sendSuccess(res, payment, isReplay ? 200 : 201, isReplay ? { idempotentReplay: true } : {});
  }),

  verify: asyncHandler(async (req, res) => {
    const result = await paymentsService.verifyPayment(
      req.validated.params.paymentId,
      req.user.id,
      req.body
    );
    return sendSuccess(res, result);
  }),

  getById: asyncHandler(async (req, res) => {
    const payment = await paymentsService.getPaymentById(req.validated.params.paymentId, req.user);
    return sendSuccess(res, payment);
  })
};
