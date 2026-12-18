import React from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import type { UserRole } from '../../api/types';
import { useAuth } from '../../context/AuthContext';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';

interface ProtectedRouteProps {
  allowedRoles?: ReadonlyArray<UserRole>;
}

export function ProtectedRoute({ allowedRoles }: ProtectedRouteProps): React.ReactElement {
  const { user, isBootstrapping } = useAuth();
  const location = useLocation();

  if (isBootstrapping) {
    return <LoadingState message="Restoring your session..." fullScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        <ErrorState
          title="403 — Access Denied"
          message={`Your account role (${user.role}) does not have permission to view this page. Allowed roles: ${allowedRoles.join(', ')}.`}
          action={
            <Link
              to="/dashboard"
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800"
            >
              Return to Dashboard
            </Link>
          }
        />
      </div>
    );
  }

  return <Outlet />;
}
