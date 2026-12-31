import { execFile } from 'node:child_process';
import { screen, type BaseWindow, type View } from 'electron';

const SCRIPT = `
  ObjC.import('AppKit');
  const heights = {};
  for (const item of ObjC.unwrap($.NSScreen.screens)) {
    const id = item.deviceDescription.objectForKey('NSScreenNumber').intValue;
    heights[id] = item.safeAreaInsets.top;
  }
  JSON.stringify(heights);
`;

/** The height of the camera notch of each screen on macOS, by the id of the screen. */
const readHeights = (): Promise<Record<number, number>> =>
  new Promise((resolve) => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT], (error, output) => {
      if (error) console.error(error);
      resolve(error ? {} : JSON.parse(output));
    });
  });

/** Keeps a page filling its window, but below the notch when the window is in full screen. */
export async function placePage(window: BaseWindow, page: View): Promise<void> {
  let heights: Record<number, number> = {};
  const place = (): void => {
    if (window.isDestroyed()) return;
    const [width, height] = window.getContentSize();
    const { id } = screen.getDisplayMatching(window.getBounds());
    const top = window.isSimpleFullScreen?.() ? (heights[id] ?? 0) : 0;
    page.setBounds({ x: 0, y: top, width, height: height - top });
  };
  const update = async (): Promise<void> => {
    if (process.platform === 'darwin') heights = await readHeights();
    place();
  };
  window.on('resize', place);
  window.on('move', place);
  screen.on('display-added', update);
  screen.on('display-removed', update);
  screen.on('display-metrics-changed', update);
  await update();
}
