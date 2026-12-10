export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'StayEase Hotel Booking & Management API',
    version: '1.0.0',
    description:
      'Production-oriented REST API for StayEase hotel discovery, daily inventory concurrency control, bookings, simulated payments, cancellations, manager operations, and platform administration.'
  },
  servers: [{ url: '/api/v1', description: 'API v1 Base Path' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT'
      }
    },
    schemas: {
      ErrorEnvelope: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'INSUFFICIENT_INVENTORY' },
              message: { type: 'string' },
              details: { type: 'array', items: { type: 'object' } }
            }
          },
          meta: {
            type: 'object',
            properties: { requestId: { type: 'string' } }
          }
        }
      }
    }
  },
  paths: {
    '/health': {
      get: { tags: ['System'], summary: 'Health & PostgreSQL readiness check', responses: { 200: { description: 'Healthy' }, 503: { description: 'Database unavailable' } } }
    },
    '/auth/register': {
      post: { tags: ['Auth'], summary: 'Register CUSTOMER account', responses: { 201: { description: 'Registered' }, 409: { description: 'Email exists' } } }
    },
    '/auth/login': {
      post: { tags: ['Auth'], summary: 'Login & issue JWT + refresh cookie', responses: { 200: { description: 'Authenticated' }, 401: { description: 'Invalid credentials' } } }
    },
    '/auth/refresh': {
      post: { tags: ['Auth'], summary: 'Rotate refresh token cookie & issue new access token', responses: { 200: { description: 'Refreshed' }, 401: { description: 'Invalid or replayed token' } } }
    },
    '/auth/logout': {
      post: { tags: ['Auth'], summary: 'Revoke refresh token family & clear cookie', responses: { 200: { description: 'Logged out' } } }
    },
    '/auth/me': {
      get: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Get authenticated user summary', responses: { 200: { description: 'OK' } } }
    },
    '/users/profile': {
      get: { tags: ['Users'], security: [{ bearerAuth: [] }], summary: 'Get profile', responses: { 200: { description: 'OK' } } },
      patch: { tags: ['Users'], security: [{ bearerAuth: [] }], summary: 'Update profile', responses: { 200: { description: 'Updated' } } }
    },
    '/users/password': {
      patch: { tags: ['Users'], security: [{ bearerAuth: [] }], summary: 'Change password & revoke sessions', responses: { 200: { description: 'Password updated' } } }
    },
    '/amenities': {
      get: { tags: ['Hotels'], summary: 'List master amenities', responses: { 200: { description: 'OK' } } }
    },
    '/hotels': {
      get: { tags: ['Hotels'], summary: 'Search active hotels with date-aware availability', responses: { 200: { description: 'Paginated hotels' } } },
      post: { tags: ['Hotels'], security: [{ bearerAuth: [] }], summary: 'Create hotel (Manager/Admin)', responses: { 201: { description: 'Created' } } }
    },
    '/hotels/{hotelId}': {
      get: { tags: ['Hotels'], summary: 'Get hotel details & room types', parameters: [{ name: 'hotelId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'OK' }, 404: { description: 'Not found' } } },
      patch: { tags: ['Hotels'], security: [{ bearerAuth: [] }], summary: 'Update hotel (Owner Manager/Admin)', parameters: [{ name: 'hotelId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Updated' } } }
    },
    '/hotels/{hotelId}/rooms': {
      get: { tags: ['Rooms'], summary: 'List active room types for hotel', parameters: [{ name: 'hotelId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'OK' } } },
      post: { tags: ['Rooms'], security: [{ bearerAuth: [] }], summary: 'Add room type (Owner Manager/Admin)', parameters: [{ name: 'hotelId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 201: { description: 'Created' } } }
    },
    '/rooms/{roomTypeId}': {
      patch: { tags: ['Rooms'], security: [{ bearerAuth: [] }], summary: 'Update room type', parameters: [{ name: 'roomTypeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Updated' } } }
    },
    '/rooms/{roomTypeId}/status': {
      patch: { tags: ['Rooms'], security: [{ bearerAuth: [] }], summary: 'Activate/deactivate room type', parameters: [{ name: 'roomTypeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Updated' } } }
    },
    '/rooms/{roomTypeId}/inventory': {
      put: { tags: ['Availability'], security: [{ bearerAuth: [] }], summary: 'Override daily inventory/price/stop-sell', parameters: [{ name: 'roomTypeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Updated' } } }
    },
    '/availability/check': {
      get: { tags: ['Availability'], summary: 'Check exact availability & nightly price breakdown', responses: { 200: { description: 'Availability report' } } }
    },
    '/bookings': {
      post: { tags: ['Bookings'], security: [{ bearerAuth: [] }], summary: 'Create PENDING_PAYMENT booking & hold inventory', responses: { 201: { description: 'Hold created' }, 409: { description: 'Insufficient inventory' } } },
      get: { tags: ['Bookings'], security: [{ bearerAuth: [] }], summary: 'List customer bookings', responses: { 200: { description: 'Paginated bookings' } } }
    },
    '/bookings/{bookingId}': {
      get: { tags: ['Bookings'], security: [{ bearerAuth: [] }], summary: 'Get booking details', parameters: [{ name: 'bookingId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'OK' } } }
    },
    '/bookings/{bookingId}/cancel': {
      post: { tags: ['Bookings'], security: [{ bearerAuth: [] }], summary: 'Cancel booking, restore inventory & refund if paid', parameters: [{ name: 'bookingId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Cancelled' } } }
    },
    '/payments/initiate': {
      post: { tags: ['Payments'], security: [{ bearerAuth: [] }], summary: 'Initiate simulated payment', responses: { 201: { description: 'Pending payment created' } } }
    },
    '/payments/{paymentId}/verify': {
      post: { tags: ['Payments'], security: [{ bearerAuth: [] }], summary: 'Verify simulated payment & confirm booking', parameters: [{ name: 'paymentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Confirmed' }, 402: { description: 'Payment failed' } } }
    },
    '/payments/{paymentId}': {
      get: { tags: ['Payments'], security: [{ bearerAuth: [] }], summary: 'Get payment details', parameters: [{ name: 'paymentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'OK' } } }
    },
    '/hotels/{hotelId}/reviews': {
      get: { tags: ['Reviews'], summary: 'List visible hotel reviews', parameters: [{ name: 'hotelId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'OK' } } }
    },
    '/bookings/{bookingId}/reviews': {
      post: { tags: ['Reviews'], security: [{ bearerAuth: [] }], summary: 'Submit verified review after COMPLETED stay', parameters: [{ name: 'bookingId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 201: { description: 'Created' } } }
    },
    '/reviews/{reviewId}': {
      delete: { tags: ['Reviews'], security: [{ bearerAuth: [] }], summary: 'Delete review & update hotel rating', parameters: [{ name: 'reviewId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Deleted' } } }
    },
    '/manager/hotels': {
      get: { tags: ['Manager'], security: [{ bearerAuth: [] }], summary: 'List assigned hotels', responses: { 200: { description: 'OK' } } }
    },
    '/manager/bookings': {
      get: { tags: ['Manager'], security: [{ bearerAuth: [] }], summary: 'List bookings for assigned hotels', responses: { 200: { description: 'OK' } } }
    },
    '/manager/bookings/{bookingId}/status': {
      patch: { tags: ['Manager'], security: [{ bearerAuth: [] }], summary: 'Mark confirmed stay COMPLETED', parameters: [{ name: 'bookingId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Updated' } } }
    },
    '/manager/analytics': {
      get: { tags: ['Manager'], security: [{ bearerAuth: [] }], summary: 'Occupancy & revenue analytics for assigned hotels', responses: { 200: { description: 'OK' } } }
    },
    '/admin/users': {
      get: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'List all users', responses: { 200: { description: 'OK' } } }
    },
    '/admin/users/{userId}': {
      patch: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'Update user role or active flag', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Updated' } } }
    },
    '/admin/hotels': {
      get: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'List all hotels across statuses', responses: { 200: { description: 'OK' } } }
    },
    '/admin/hotels/{hotelId}/status': {
      patch: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'Approve, deactivate, or suspend hotel', parameters: [{ name: 'hotelId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Updated' } } }
    },
    '/admin/bookings': {
      get: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'List all platform bookings', responses: { 200: { description: 'OK' } } }
    },
    '/admin/payments': {
      get: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'List all platform payment records', responses: { 200: { description: 'OK' } } }
    },
    '/admin/analytics': {
      get: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'Platform-wide KPIs & revenue summary', responses: { 200: { description: 'OK' } } }
    },
    '/notifications': {
      get: { tags: ['Notifications'], security: [{ bearerAuth: [] }], summary: 'List user notifications', responses: { 200: { description: 'OK' } } }
    },
    '/notifications/{notificationId}/read': {
      patch: { tags: ['Notifications'], security: [{ bearerAuth: [] }], summary: 'Mark notification read', parameters: [{ name: 'notificationId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Marked read' } } }
    }
  }
};
