import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { usersController } from './users.controller.js';
import { changePasswordSchema, updateProfileSchema } from './users.validator.js';

const router = Router();

router.use(authenticate);

router.get('/profile', usersController.getProfile);
router.patch('/profile', validate(updateProfileSchema), usersController.updateProfile);
router.patch('/password', validate(changePasswordSchema), usersController.changePassword);

export default router;
