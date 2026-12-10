import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { notificationsController } from './notifications.controller.js';
import { listNotificationsSchema, notificationIdParamSchema } from './notifications.validator.js';

const router = Router();

router.use(authenticate);

router.get('/', validate(listNotificationsSchema), notificationsController.listMine);
router.patch('/:notificationId/read', validate(notificationIdParamSchema), notificationsController.markRead);

export default router;
