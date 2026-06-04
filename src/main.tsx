import React from "react"
import ReactDOM from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "react-router-dom"

import { router } from "@/app/router"
import { ConfigCenterSyncProvider } from "@/shared/config-center/ConfigCenterSyncProvider"
import { installElectronFrontendDebugMode } from "@/shared/electron/frontendDebugMode"
import "@/styles.css"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
})

installElectronFrontendDebugMode()

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ConfigCenterSyncProvider>
        <RouterProvider router={router} />
      </ConfigCenterSyncProvider>
    </QueryClientProvider>
  </React.StrictMode>,
)
