import React from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../components/ui/EmptyState';

export function NotFoundPage(): React.ReactElement {
  return (
    <div className="mx-auto max-w-xl py-12">
      <EmptyState
        title="404 — Page not found"
        description="The page you requested does not exist or has moved."
        action={
          <Link
            to="/dashboard"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Go to Dashboard
          </Link>
        }
      />
    </div>
  );
}
