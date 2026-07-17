import { createBrowserRouter, createRoutesFromElements, Route, Navigate, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import LoginPage from './pages/LoginPage'
import PlansPage from './pages/PlansPage'
import PlanEditPage from './pages/PlanEditPage'
import InvitePage from './pages/InvitePage'
import AdminPage from './pages/AdminPage'
import ExploreDetailPage from './pages/ExploreDetailPage'
import ExplorePage from './pages/ExplorePage'
import ProfilePage from './pages/ProfilePage'
import ProfileEditPage from './pages/ProfileEditPage'
import MemorySettingsPage from './pages/MemorySettingsPage'
import SettingsPage from './pages/SettingsPage'
import FriendsPage from './pages/FriendsPage'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import TabLayout from './components/TabLayout'
import { ToastProvider } from './components/Toast'

const queryClient = new QueryClient()

const router = createBrowserRouter(
  createRoutesFromElements(
    <>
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
        <Route path="/explore" element={<ExplorePage />} />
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
      <Route
        path="/u/:userId"
        element={
          <ProtectedRoute>
            <ProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile/edit"
        element={
          <ProtectedRoute>
            <ProfileEditPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/memory"
        element={
          <ProtectedRoute>
            <MemorySettingsPage />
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
    </>,
  ),
)

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  )
}
