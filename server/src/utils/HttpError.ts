/**
 * HTTP error class used throughout controllers.
 *
 * Design decision: a single class with a `statusCode` field lets our global
 * error handler (errorMiddleware) inspect the code and reply correctly,
 * instead of branching on instanceof for a dozen error subclasses.
 */
export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}
