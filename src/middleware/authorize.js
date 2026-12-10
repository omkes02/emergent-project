import { AppError } from '../utils/AppError.js';

/**
 * Enforces role-based access control on authenticated routes.
 * @param {...('CUSTOMER'|'HOTEL_MANAGER'|'ADMIN')} allowedRoles
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required.'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          'FORBIDDEN',
          `Access denied. Required role: ${allowedRoles.join(' or ')}.`
        )
      );
    }

    return next();
  };
}
