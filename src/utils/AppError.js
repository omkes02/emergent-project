export class AppError extends Error {
  /**
   * Operational application error with HTTP status and machine-readable code.
   * @param {number} statusCode
   * @param {string} code
   * @param {string} message
   * @param {Array<{field?: string, message: string}>|null} details
   */
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}
