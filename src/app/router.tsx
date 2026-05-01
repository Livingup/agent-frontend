import { Navigate, createBrowserRouter } from "react-router-dom"

import { ChatPage } from "@/features/chat/components/ChatPage"
import { SettingsPage } from "@/features/settings/SettingsPage"
import { StudioPage } from "@/features/studio/StudioPage"
import { AppShell } from "@/shared/layout/AppShell"

export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/chat" replace /> },
      { path: "chat", element: <ChatPage /> },
      { path: "studio", element: <StudioPage /> },
      { path: "settings", element: <SettingsPage /> },
    ],
  },
])
