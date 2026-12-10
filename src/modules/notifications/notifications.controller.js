import { prisma } from '../../config/db.js';
import { AppError } from '../../utils/AppError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination.js';
import { sendPaginated, sendSuccess } from '../../utils/response.js';

export const notificationsController = {
  listMine: asyncHandler(async (req, res) => {
    const { unreadOnly } = req.validated.query;
    const { page, limit, skip } = parsePagination(req.validated.query);
    const where = {
      userId: req.user.id,
      ...(unreadOnly ? { isRead: false } : {})
    };

    const [totalItems, items] = await prisma.$transaction([
      prisma.notification.count({ where }),
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    return sendPaginated(res, items, buildPaginationMeta({ page, limit, totalItems }));
  }),

  markRead: asyncHandler(async (req, res) => {
    const { notificationId } = req.validated.params;
    const existing = await prisma.notification.findUnique({ where: { id: notificationId } });

    if (!existing) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    if (existing.userId !== req.user.id) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this notification.');
    }

    const updated = await prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true, readAt: existing.readAt ?? new Date() }
    });

    return sendSuccess(res, updated);
  })
};
