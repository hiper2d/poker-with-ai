/** Reads the browser's signals in the page. Client only. A browser may refuse any of it, so nothing here throws. */
import type { BrowserSignals } from './signals';

function graphicsCard(): string | undefined {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    return typeof name === 'string' ? name : undefined;
  } catch {
    return undefined;
  }
}

export function collectSignals(): BrowserSignals {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  return {
    gpu: graphicsCard(),
    screenW: window.screen?.width,
    screenH: window.screen?.height,
    dpr: window.devicePixelRatio,
    colorDepth: window.screen?.colorDepth,
    platform: systemOf(nav.userAgent),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    languages: [...(nav.languages ?? [])],
    cores: nav.hardwareConcurrency,
    memory: nav.deviceMemory,
    touchPoints: nav.maxTouchPoints,
    mobile: nav.userAgentData?.mobile ?? /Mobi|Android|iPhone|iPad/i.test(nav.userAgent),
  };
}

/** One name per system in every browser: Chrome and Firefox call the same Mac by different ones elsewhere. */
export function systemOf(userAgent: string): string | undefined {
  return [
    ['iOS', /iPhone|iPad|iPod/],
    ['Android', /Android/],
    ['Windows', /Windows/],
    ['macOS', /Mac OS X|Macintosh/],
    ['ChromeOS', /CrOS/],
    ['Linux', /Linux/],
  ].find(([, pattern]) => (pattern as RegExp).test(userAgent))?.[0] as string | undefined;
}
