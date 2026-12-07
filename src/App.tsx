import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from './auth';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Integration from './pages/Integration';
import RecordsIndex from './pages/RecordsIndex';
import RecordForm from './pages/RecordForm';
import RecordShow from './pages/RecordShow';

function Protected({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return null;
  return user ? <>{children}</> : <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
}

export default function App() {
  return (
    <AuthProvider>
      <Layout>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<Protected><Dashboard /></Protected>} />
          <Route path="/integration" element={<Protected><Integration /></Protected>} />
          <Route path="/records/:segment" element={<Protected><RecordsIndex /></Protected>} />
          <Route path="/records/:segment/create" element={<Protected><RecordForm /></Protected>} />
          <Route path="/records/:segment/:id" element={<Protected><RecordShow /></Protected>} />
          <Route path="/records/:segment/:id/edit" element={<Protected><RecordForm /></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </AuthProvider>
  );
}
