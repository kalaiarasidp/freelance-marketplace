import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { normalizeError } from '../../api/client';

interface ErrorStateProps {
  title?: string;
  error?: unknown;
  message?: string;
  onRetry?: () => void;
  action?: React.ReactNode;
}

export function ErrorState({
  title = 'Something went wrong',
  error,
  message,
  onRetry,
  action,
}: ErrorStateProps): React.ReactElement {
  const apiErr = error ? normalizeError(error) : null;
  const resolvedMessage = message ?? apiErr?.message ?? 'Unable to complete this request.';
  const fieldEntries = apiErr?.details ? Object.entries(apiErr.details) : [];

  return (
    <div
      role="alert"
      className="rounded-xl border border-rose-200 bg-rose-50/70 p-6 text-rose-950 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-1 text-sm text-rose-800">{resolvedMessage}</p>

          {fieldEntries.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-rose-800">
              {fieldEntries.map(([field, msgs]) => (
                <li key={field}>
                  <span className="font-medium">{field}:</span> {msgs.join(', ')}
                </li>
              ))}
            </ul>
          )}

          {apiErr && (apiErr.code || apiErr.requestId) && (
            <p className="mt-2 font-mono text-xs text-rose-700">
              {apiErr.code}
              {apiErr.requestId ? ` · requestId: ${apiErr.requestId}` : ''}
            </p>
          )}

          {(onRetry || action) && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-rose-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Try again
                </button>
              )}
              {action}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
