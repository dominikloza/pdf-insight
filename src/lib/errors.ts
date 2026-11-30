export type AppErrorCode =
  | 'FILE_TYPE'
  | 'FILE_TOO_LARGE'
  | 'FILE_EMPTY'
  | 'FILE_MULTIPLE'
  | 'PDF_INVALID'
  | 'PDF_PASSWORD'
  | 'PDF_NO_TEXT'
  | 'CONFIG'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'RATE_LIMITED'
  | 'AI_QUOTA'
  | 'AI_INVALID'
  | 'AI_BLOCKED'
  | 'TEXT_TOO_LONG'
  | 'SERVER';

/**
 * Błąd aplikacji z komunikatem po polsku, gotowym do pokazania użytkownikowi.
 * `retryable` decyduje, czy UI pokazuje przycisk „Spróbuj ponownie” dla tego samego pliku.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly retryable: boolean;

  constructor(code: AppErrorCode, message: string, retryable: boolean) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.retryable = retryable;
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new AppError('ABORTED', 'Analiza została anulowana.', true);
  }
  return new AppError('SERVER', 'Wystąpił nieoczekiwany błąd. Spróbuj ponownie.', true);
}
