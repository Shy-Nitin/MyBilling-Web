import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: 1,
    },
  },
});

export function getTenantKey(
  user?: { id?: number } | null,
  activeWorkspace?: { id?: number } | null
): string {
  return String(activeWorkspace?.id ?? user?.id ?? "self");
}
