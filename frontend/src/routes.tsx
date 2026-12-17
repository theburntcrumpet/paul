import type { RouteObject } from 'react-router'
import { RequireAuth } from './auth/RequireAuth'
import { AppShell } from './components/AppShell'
import { ChangePasswordPage } from './pages/ChangePasswordPage'
import { DictionaryPage } from './pages/DictionaryPage'
import { LibraryPage } from './pages/LibraryPage'
import { LoginPage } from './pages/LoginPage'
import { ExportPage } from './export/ExportPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { SettingsPage } from './pages/SettingsPage'
import { UsersPage } from './pages/UsersPage'

export const routes: RouteObject[] = [
  { path: 'login', element: <LoginPage /> },
  { path: 'change-password', element: <ChangePasswordPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <LibraryPage /> },
          {
            path: 'books/:bookId',
            // CodeMirror is large; only load it when a book is opened.
            lazy: () => import('./pages/EditorPage').then((m) => ({ Component: m.EditorPage })),
            hydrateFallbackElement: <p className="p-8 text-muted">Opening the book…</p>,
          },
          { path: 'books/:bookId/export', element: <ExportPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: 'settings/users', element: <UsersPage /> },
          { path: 'settings/dictionary', element: <DictionaryPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]
