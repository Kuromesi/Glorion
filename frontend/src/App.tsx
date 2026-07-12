import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import LoginPage from './pages/LoginPage'
import PlansPage from './pages/PlansPage'
import PlanEditPage from './pages/PlanEditPage'
import InvitePage from './pages/InvitePage'
import AdminPage from './pages/AdminPage'
import ExploreDetailPage from './pages/ExploreDetailPage'
// TODO: re-enable once polished
// import ExplorePage from './pages/ExplorePage'
import ProfilePage from './pages/ProfilePage'
import SettingsPage from './pages/SettingsPage'
import FriendsPage from './pages/FriendsPage'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import TabLayout from './components/TabLayout'
import { ToastProvider } from './components/Toast'

const queryClient = new QueryClient()

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            {/* Bottom-tab section shares one persistent TabBar (see TabLayout) so tab-switch animations play. */}
            <Route
              element={
                <ProtectedRoute>
                  <TabLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/plans" element={<PlansPage />} />
              <Route path="/friends" element={<FriendsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
            <Route
              path="/plans/:id/edit"
              element={
                <ProtectedRoute>
                  <PlanEditPage />
                </ProtectedRoute>
              }
            />
            {/* TODO: re-enable once polished */}
            {/* <Route path="/explore" element={<ExplorePage />} /> */}
            <Route
              path="/u/:userId"
              element={
                <ProtectedRoute>
                  <ProfilePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/explore/:id"
              element={
                <ProtectedRoute>
                  <ExploreDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/invites/:id"
              element={
                <ProtectedRoute>
                  <InvitePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <AdminRoute>
                  <AdminPage />
                </AdminRoute>
              }
            />
            <Route path="*" element={<Navigate to="/plans" replace />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}
