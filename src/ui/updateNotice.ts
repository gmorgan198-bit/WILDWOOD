declare const __VERSION__: string;

/** When the running build was made. */
export const version = __VERSION__;

const EVERY = 5 * 60 * 1000;

/** Offers a reload when the site has a newer build. Phones often bring back an old page from memory. */
export function watchForUpdates(button: HTMLButtonElement): void {
  if (!import.meta.env.PROD) return;
  let latest = version;
  const look = async (): Promise<void> => {
    if (document.hidden) return;
    try {
      const reply = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!reply.ok) return;
      const found = ((await reply.json()) as { version?: unknown }).version;
      if (typeof found !== 'string') return;
      latest = found;
      button.hidden = latest === version;
    } catch {
      // Offline. The game carries on as it is.
    }
  };
  // A new address, so the browser can't answer with the page it kept.
  button.addEventListener('click', () => location.replace(`${location.pathname}?v=${encodeURIComponent(latest)}`));
  document.addEventListener('visibilitychange', () => void look());
  window.addEventListener('pageshow', () => void look());
  setInterval(() => void look(), EVERY);
  void look();
}
