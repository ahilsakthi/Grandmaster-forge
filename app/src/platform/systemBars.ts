// Status-bar / gesture-bar icon colour (Android edge-to-edge). The page draws behind the bars, so their icons must contrast
// with the app's own background: when the player forces light or dark in Settings it can differ from the phone's theme.
// Off-device (browser, tests) this is a no-op.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

export type ThemeChoice = 'system' | 'light' | 'dark';

/** Capacitor names the style after the BACKGROUND: Dark = light icons on a dark background. */
export function systemBarsStyleFor(theme: ThemeChoice): SystemBarsStyle {
  return theme === 'dark' ? SystemBarsStyle.Dark : theme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Default;
}

export async function syncSystemBars(theme: ThemeChoice): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try { await SystemBars.setStyle({ style: systemBarsStyleFor(theme) }); } catch { /* plugin missing: keep the native default */ }
}
