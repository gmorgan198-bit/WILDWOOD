/** Not in every TypeScript DOM library, and missing on some browsers. */
type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>;
};

/** Android only allows an orientation lock once the page is fullscreen. */
export function setUpFullscreen(button: HTMLButtonElement): void {
  const refresh = (): void => {
    const alreadyFull =
      document.fullscreenElement !== null || matchMedia('(display-mode: fullscreen)').matches;
    button.hidden = alreadyFull || !document.fullscreenEnabled;
  };

  button.addEventListener('click', async () => {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await (screen.orientation as LockableOrientation).lock?.('landscape');
    } catch (error) {
      // Not fatal: the rotate prompt covers portrait.
      console.warn('Fullscreen or landscape lock unavailable', error);
    }
  });
  document.addEventListener('fullscreenchange', refresh);
  refresh();
}
