import React from 'react';
import { Loader2 } from 'lucide-react';

interface LoadingStateProps {
  message?: string;
  fullScreen?: boolean;
}

export function LoadingState({
  message = 'Loading...',
  fullScreen = false,
}: LoadingStateProps): React.ReactElement {
  const containerClass = fullScreen
    ? 'flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6'
    : 'flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-10 text-center shadow-sm';

  return (
    <div role="status" aria-live="polite" className={containerClass}>
      <Loader2 className="h-7 w-7 animate-spin text-indigo-600" aria-hidden="true" />
      <p className="mt-3 text-sm font-medium text-slate-600">{message}</p>
    </div>
  );
}

export function CardSkeletonList({ count = 3 }: { count?: number }): React.ReactElement {
  return (
    <div className="space-y-3" aria-label="Loading items">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="animate-pulse rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="h-5 w-1/3 rounded bg-slate-200" />
          <div className="mt-3 h-4 w-5/6 rounded bg-slate-100" />
          <div className="mt-2 h-4 w-2/3 rounded bg-slate-100" />
          <div className="mt-4 flex gap-2">
            <div className="h-6 w-16 rounded-full bg-slate-100" />
            <div className="h-6 w-20 rounded-full bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
