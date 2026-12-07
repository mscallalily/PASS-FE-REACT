import { PrivilegedSetupGate } from './components/PrivilegedAccountSetup';
import React, { lazy, Suspense } from 'react';
import AppErrorBoundary from './components/AppErrorBoundary';
import EmailCodeVerification from './components/EmailCodeVerification';
const PendingAccountPage = lazy(() => import('./pages/PendingAccountPage'));
import { BrowserRouter, Routes, Route, Navigate, Outlet, useParams, useSearchParams, useLocation } from 'react-router-dom';
import { legacyReportType, recordHistoryReport } from './lib/reportConfig';
import { AuthProvider, useAuth, UserRole } from './context/AuthContext';
import { LicenseProvider } from './context/LicenseContext';
import { LiveSyncProvider } from './lib/liveSync';
import Layout from './components/Layout';

const LandingPage = lazy(() => import('./pages/LandingPage'));
const GuestLandingPage = lazy(() => import('./pages/GuestLandingPage'));
const GuestDashboardPage = lazy(() => import('./pages/GuestDashboardPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const GuestRegisterPage = lazy(() => import('./pages/GuestRegisterPage'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const MobileApp = lazy(() => import('./pages/MobileAccessPage'));

const Dashboard = lazy(() => import('./pages/app/Dashboard'));
const UserManagement = lazy(() => import('./pages/app/UserManagement'));
const VehicleManagement = lazy(() => import('./pages/app/VehicleManagement'));
const VehicleRelease = lazy(() => import('./pages/app/VehicleRelease'));
const RFIDManagement = lazy(() => import('./pages/app/RFIDManagement'));
const ParkingOperations = lazy(() => import('./pages/app/ParkingOperations'));
const VisitorQR = lazy(() => import('./pages/app/VisitorQR'));
const Reports = lazy(() => import('./pages/app/Reports'));
const AuditLogs = lazy(() => import('./pages/app/AuditLogs'));
const Violations = lazy(() => import('./pages/app/Violations'));
const HardwareStation = lazy(() => import('./pages/app/HardwareStation'));
const Settings = lazy(() => import('./pages/app/Settings'));
const Profile = lazy(() => import('./pages/app/Profile'));
const Notifications = lazy(() => import('./pages/app/Notifications'));
const ParkingHistory = lazy(() => import('./pages/app/ParkingHistory'));

/** Shown briefly while a saved session is restored, instead of redirecting to /login. */
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));

function SessionLoading() {
  return <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">Loading your session…</div>;
}

function ProtectedApp() {
  const { isAuthenticated, user, ready } = useAuth();
  if (!ready) return <SessionLoading />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.emailVerified === false && ['student', 'faculty', 'employee', 'guest'].includes(user?.role ?? '')) return <Navigate to="/verify-email" replace />;
  if (user?.accountStatus === 'pending') return <PendingAccountPage />;
  if (user?.accountStatus && user.accountStatus !== 'active') return <AccessDenied />;
  if (user?.role === 'guest') return <Navigate to="/guest-dashboard" replace />;
  return <Layout><Outlet /></Layout>;
}

function GuestRoute() {
  const { isAuthenticated, user, ready } = useAuth();
  if (!ready) return <SessionLoading />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.emailVerified === false) return <Navigate to="/verify-email" replace />;
  if (user?.accountStatus && user.accountStatus !== 'active') return <AccessDenied />;
  if (user?.role !== 'guest') return <Navigate to="/app/dashboard" replace />;
  return <Outlet />;
}

function RoleRoute({ roles, children }: { roles: UserRole[]; children: React.ReactNode }) {
  const { user } = useAuth();
  return roles.includes(user?.role ?? null) ? <>{children}</> : <AccessDenied />;
}

function LegacySettingsRedirect() {
  const { section } = useParams();
  return <Navigate to={['profile', 'security', 'system', 'backup'].includes(section ?? '') ? `/app/settings?section=${section}` : '/app/settings'} replace />;
}

/** Old /app/reports/:category links open the same report in the consolidated page. */
function LegacyReportRedirect() {
  const { category } = useParams();
  const type = legacyReportType(category);
  return <Navigate to={type ? `/app/reports?category=${encodeURIComponent(type)}` : '/app/audit'} replace />;
}

/** The former Records & History page: change history is now the "Record change history" report. Old links keep their record. */
function RecordHistoryRedirect() {
  const [params] = useSearchParams();
  return <Navigate to={recordHistoryReport(params)} replace />;
}

function AdminRedirect({ to, children }: { to: string; children: React.ReactNode }) {
  const { user } = useAuth();
  return user?.role === 'admin' ? <Navigate to={to} replace /> : <>{children}</>;
}

function StaffAccessRedirect({ children, to = '/app/rfid/monitor' }: { children: React.ReactNode; to?: string }) {
  const { user } = useAuth();
  return user?.role === 'parking_staff' ? <Navigate to={to} replace /> : <>{children}</>;
}

function LegacyParkingTransactions() {
  const [params] = useSearchParams();
  const query = new URLSearchParams(params);
  query.set('view', 'transactions');
  return <Navigate to={`/app/rfid/monitor?${query}`} replace />;
}

function StaffParkingRedirect({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { state } = useLocation();
  return user?.role === 'parking_staff' ? <Navigate to="/app/dashboard" state={state} replace /> : <>{children}</>;
}

function AccessDenied() {
  const { logout } = useAuth();
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8">
      <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mb-5 text-red-600 font-bold text-2xl">!</div>
      <h2 className="text-2xl font-bold text-navy mb-2">Access Denied</h2>
      <p className="text-slate-500 max-w-sm">You don't have permission to view this page. Contact your administrator if you believe this is an error.</p>
      <button className="mt-5 text-blue-700" onClick={() => { void logout(); }}>Sign out</button>
    </div>
  );
}

function AppRoutes() {
  return (
    <Routes>
      {/* Public */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/guest" element={<GuestLandingPage />} />
      <Route path="/verify-email" element={<div className="min-h-screen bg-slate-50 p-6 flex items-center"><EmailCodeVerification /></div>} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/register/guest" element={<GuestRegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/mobile" element={<MobileApp />} />

      {/* Guest dashboard (separate from regular user) */}
      <Route element={<GuestRoute />}>
        <Route path="/guest-dashboard" element={<GuestDashboardPage />} />
        <Route path="/guest-dashboard/:section" element={<GuestDashboardPage />} />
      </Route>

      {/* Protected app routes */}
      <Route path="/app" element={<ProtectedApp />}>
        <Route index element={<Navigate to="/app/dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        {/* Admin profile and account security live in Settings (Phase 2). */}
        <Route path="profile" element={<AdminRedirect to="/app/settings?section=profile"><Profile /></AdminRedirect>} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="my-history" element={<RoleRoute roles={['student', 'faculty', 'employee']}><ParkingHistory /></RoleRoute>} />
        <Route path="users" element={<RoleRoute roles={['admin']}><UserManagement /></RoleRoute>} />
        {/* Legacy links redirect to the consolidated account-management screen. */}
        <Route path="users/requests" element={<Navigate to="/app/users?status=pending" replace />} />
        <Route path="roles" element={<RoleRoute roles={['admin']}><UserManagement /></RoleRoute>} />
        {/* Admin reports and owner requests retain their own role-specific destinations. */}
        <Route path="vehicle-releases" element={<RoleRoute roles={['admin', 'parking_staff', 'student', 'faculty', 'employee']}><AdminRedirect to="/app/reports?category=releases"><StaffAccessRedirect to="/app/rfid/monitor?view=releases"><VehicleRelease /></StaffAccessRedirect></AdminRedirect></RoleRoute>} />
        {/* Admin reads licenses and vehicle documents in All Users > user details (no License Verification tab). */}
        <Route path="vehicles" element={<RoleRoute roles={['admin', 'parking_staff', 'student', 'faculty', 'employee']}><AdminRedirect to="/app/users"><StaffAccessRedirect><VehicleManagement /></StaffAccessRedirect></AdminRedirect></RoleRoute>} />
        <Route path="vehicles/licenses" element={<RoleRoute roles={['admin', 'parking_staff']}><AdminRedirect to="/app/users"><StaffAccessRedirect><VehicleManagement /></StaffAccessRedirect></AdminRedirect></RoleRoute>} />
        {/* Removed member tabs (Authorization Status, Driver & License): old links open My Vehicle. */}
        <Route path="vehicles/status" element={<Navigate to="/app/vehicles" replace />} />
        <Route path="vehicles/rfid-requests" element={<RoleRoute roles={['student', 'faculty', 'employee']}><VehicleManagement /></RoleRoute>} />
        <Route path="vehicles/register" element={<RoleRoute roles={['student', 'faculty', 'employee']}><VehicleManagement /></RoleRoute>} />
        {/* Legacy authorization links open the role's current workspace. */}
        <Route path="vehicles/authorization" element={<RoleRoute roles={['admin', 'parking_staff']}><AdminRedirect to="/app/users"><StaffAccessRedirect><VehicleManagement /></StaffAccessRedirect></AdminRedirect></RoleRoute>} />
        <Route path="drivers" element={<Navigate to="/app/vehicles" replace />} />
        <Route path="rfid" element={<RoleRoute roles={['admin', 'parking_staff']}><StaffAccessRedirect><RFIDManagement /></StaffAccessRedirect></RoleRoute>} />
        <Route path="rfid/simulator" element={<RoleRoute roles={['admin', 'parking_staff']}><RFIDManagement /></RoleRoute>} />
        <Route path="rfid/monitor" element={<RoleRoute roles={['admin', 'parking_staff']}><AdminRedirect to="/app/reports?category=rfid-access"><RFIDManagement /></AdminRedirect></RoleRoute>} />
        <Route path="rfid/inventory" element={<RoleRoute roles={['admin']}><RFIDManagement /></RoleRoute>} />
        <Route path="parking/operations" element={<RoleRoute roles={['parking_staff']}><StaffParkingRedirect><ParkingOperations /></StaffParkingRedirect></RoleRoute>} />
        <Route path="parking/transactions" element={<RoleRoute roles={['parking_staff']}><LegacyParkingTransactions /></RoleRoute>} />
        <Route path="parking" element={<RoleRoute roles={['admin']}><ParkingOperations /></RoleRoute>} />
        <Route path="parking/layout" element={<RoleRoute roles={['admin', 'parking_staff', 'student', 'faculty', 'employee']}><AdminRedirect to="/app/parking"><StaffParkingRedirect><ParkingOperations /></StaffParkingRedirect></AdminRedirect></RoleRoute>} />
        <Route path="parking/occupancy" element={<RoleRoute roles={['admin', 'parking_staff']}><AdminRedirect to="/app/parking"><StaffParkingRedirect><ParkingOperations /></StaffParkingRedirect></AdminRedirect></RoleRoute>} />
        <Route path="parking/availability" element={<RoleRoute roles={['parking_staff', 'student', 'faculty', 'employee']}><StaffParkingRedirect><ParkingOperations /></StaffParkingRedirect></RoleRoute>} />
        {/* Visitor decisions are Parking Staff work (Phase 2); Admin reads visitor history in Reports. */}
        <Route path="visitors/passes" element={<RoleRoute roles={['admin', 'parking_staff']}><AdminRedirect to="/app/reports?category=visitors"><Navigate to="/app/visitors" replace /></AdminRedirect></RoleRoute>} />
        <Route path="visitors" element={<RoleRoute roles={['admin', 'parking_staff']}><AdminRedirect to="/app/reports?category=visitors"><VisitorQR /></AdminRedirect></RoleRoute>} />
        <Route path="qr-verify" element={<RoleRoute roles={['admin', 'parking_staff']}><AdminRedirect to="/app/reports?category=visitors"><Navigate to="/app/visitors?scan=1" replace /></AdminRedirect></RoleRoute>} />
        <Route path="reports" element={<RoleRoute roles={['admin']}><Reports /></RoleRoute>} />
        <Route path="reports/:category" element={<RoleRoute roles={['admin']}><LegacyReportRedirect /></RoleRoute>} />
        <Route path="records/accounts" element={<Navigate to="/app/reports?category=archived-users" replace />} />
        <Route path="records/vehicles" element={<Navigate to="/app/reports?category=archived-vehicles" replace />} />
        {/* Records & History was removed: its history view is the "Record change history" report. */}
        <Route path="records/history" element={<RoleRoute roles={['admin']}><RecordHistoryRedirect /></RoleRoute>} />
        <Route path="records" element={<RoleRoute roles={['admin']}><RecordHistoryRedirect /></RoleRoute>} />
        <Route path="audit" element={<RoleRoute roles={['admin']}><AuditLogs /></RoleRoute>} />
        <Route path="violations" element={<RoleRoute roles={['parking_staff']}><Violations /></RoleRoute>} />
        <Route path="settings/:section" element={<RoleRoute roles={['admin']}><LegacySettingsRedirect /></RoleRoute>} />
        <Route path="hardware" element={<RoleRoute roles={['admin', 'parking_staff']}><HardwareStation /></RoleRoute>} />
        {/* Settings (Phase 2): Profile, Account Security, System Settings, Data Backup and Recovery. */}
        <Route path="settings" element={<RoleRoute roles={['admin']}><Settings /></RoleRoute>} />
        <Route path="*" element={<AccessDenied />} />
      </Route>

      <Route path="*" element={<main className="min-h-screen p-6 flex items-center justify-center"><div><h1 className="text-xl font-bold">Page not found</h1><a href="/" className="block text-blue-700 mt-4">Back to Home</a></div></main>} />
    </Routes>
  );
}

function UserServices() {
  const { user } = useAuth();
  const routes = <Suspense fallback={<SessionLoading />}><AppRoutes /></Suspense>;
  // Pending accounts may read /me and logout only. Mount their status page
  // without protected background services, which would be denied by the API.
  const emailRequired = ['student', 'faculty', 'employee', 'guest'].includes(user?.role || '');
  if (user && (user.accountStatus !== 'active' || (emailRequired && user.emailVerified === false))) return routes;
  return <LiveSyncProvider key={user?.id || 'anonymous'}><LicenseProvider>{routes}</LicenseProvider></LiveSyncProvider>;
}
export default function App() {
  return <AppErrorBoundary><BrowserRouter><AuthProvider>
        <PrivilegedSetupGate><UserServices /></PrivilegedSetupGate>
      </AuthProvider></BrowserRouter></AppErrorBoundary>;
}
