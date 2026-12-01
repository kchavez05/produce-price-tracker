'use client';

import { useTheme } from '@/hooks/useTheme';

/**
 * v2.0 M4-9: keeps every screen in step with the system light/dark setting while the app is open. The head script only sets
 * the theme once per page load; this mounts the same listener Settings uses (system changes, other tabs, theme-color tags)
 * from the root layout, so Shop, Pantry, Plan and the document pages follow a change without a reload. It renders nothing.
 */
export default function ThemeWatcher() {
  useTheme();
  return null;
}
