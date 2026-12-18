import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ApiClientError } from './api/client';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { PublicOnlyRoute } from './components/auth/PublicOnlyRoute';
import { AppLayout } from './components/layout/AppLayout';
import { AuthProvider } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import { CreateProjectPage } from './pages/CreateProjectPage';
import { DashboardPage } from './pages/DashboardPage';
import { EditProjectPage } from './pages/EditProjectPage';
import { LoginPage } from './pages/LoginPage';
import { MyContractsPage } from './pages/MyContractsPage';
import { GigsPage } from './pages/GigsPage';
import { MyProjectsPage } from './pages/MyProjectsPage';
import { MyProposalsPage } from './pages/MyProposalsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { RegisterPage } from './pages/RegisterPage';

const AdminPage = React.lazy(() => import('./pages/AdminPage').then(module => ({ default: module.AdminPage })));
const ContractDetailPage = React.lazy(() => import('./pages/ContractDetailPage').then(module => ({ default: module.ContractDetailPage })));
const FreelancerProfilePage = React.lazy(() => import('./pages/FreelancerProfilePage').then(module => ({ default: module.FreelancerProfilePage })));
const PaymentsPage = React.lazy(() => import('./pages/PaymentsPage').then(module => ({ default: module.PaymentsPage })));
const ProjectDetailPage = React.lazy(() => import('./pages/ProjectDetailPage').then(module => ({ default: module.ProjectDetailPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        if (error instanceof ApiClientError && error.status >= 400 && error.status < 500) {
          return false;
        }
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
    },
  },
});

export default function App(): React.ReactElement {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SocketProvider>
          <BrowserRouter>
            <React.Suspense fallback={<p role="status" className="p-8 text-center">Loading…</p>}>
              <Routes>
                <Route element={<PublicOnlyRoute />}>
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                </Route>

                <Route element={<ProtectedRoute allowedRoles={['client', 'freelancer', 'admin']} />}>
                  <Route element={<AppLayout />}>
                    <Route path="/" element={<Navigate to="/dashboard" replace />} />
                    <Route path="/dashboard" element={<DashboardPage />} />
                    <Route path="/projects" element={<ProjectsPage />} />
                    <Route path="/gigs" element={<GigsPage />} />
                    <Route path="/projects/:id" element={<ProjectDetailPage />} />
                    <Route path="/contracts/:id" element={<ContractDetailPage />} />

                    <Route element={<ProtectedRoute allowedRoles={['client', 'freelancer']} />}>
                      <Route path="/contracts" element={<MyContractsPage />} />
                      <Route path="/payments" element={<PaymentsPage />} />
                      <Route path="/orders" element={<MyContractsPage ordersOnly />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedRoles={['freelancer']} />}>
                      <Route path="/profile" element={<FreelancerProfilePage />} />
                      <Route path="/my-proposals" element={<MyProposalsPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedRoles={['client']} />}>
                      <Route path="/my-projects" element={<MyProjectsPage />} />
                      <Route path="/projects/new" element={<CreateProjectPage />} />
                      <Route path="/projects/:id/edit" element={<EditProjectPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
                      <Route path="/admin" element={<AdminPage />} />
                    </Route>

                    <Route path="*" element={<NotFoundPage />} />
                  </Route>
                </Route>
              </Routes>
            </React.Suspense>
          </BrowserRouter>
        </SocketProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
