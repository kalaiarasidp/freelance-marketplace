import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { LoadingState } from '../ui/LoadingState';

export function PublicOnlyRoute(): React.ReactElement {
  const { user, isBootstrapping } = useAuth();
  const location = useLocation();

  if (isBootstrapping) {
    return <LoadingState message="Checking session..." fullScreen />;
  }

  if (user) {
    const state = location.state as { from?: { pathname?: string } } | null;
    const target = state?.from?.pathname ?? '/dashboard';
    return <Navigate to={target} replace />;
  }

  return <Outlet />;
}
