import { BrowserWindow, type BaseWindow } from 'electron';
import { join } from 'node:path';
import type { Saving } from '../shared.ts';

const MAC = process.platform === 'darwin';
/** How long the message takes to leave, in milliseconds. */
const LEAVE = 500;

/**
 * The message in the corner about saving, over a game that goes on. Its window never takes the
 * keyboard, and on Linux that also puts it above a game that fills the screen.
 */
export class SavingMessage {
  private readonly owner: BaseWindow;
  private readonly window: BrowserWindow;
  private readonly loaded: Promise<void>;
  private leaving: NodeJS.Timeout | undefined;
  private shown = false;

  constructor(owner: BaseWindow) {
    this.owner = owner;
    this.window = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      roundedCorners: false,
      resizable: false,
      skipTaskbar: true,
      focusable: false,
      ...(MAC && { type: 'panel' }),
      webPreferences: { preload: join(__dirname, 'preload.cjs'), devTools: false },
    });
    this.window.setAlwaysOnTop(true);
    this.window.setIgnoreMouseEvents(true);
    if (MAC) {
      this.window.setHiddenInMissionControl(true);
      this.window.setOpacity(0);
    }
    owner.on('closed', () => this.window.destroy());
    this.loaded = this.window.loadFile(join(__dirname, 'saving.html'));
    this.loaded.catch(console.error);
  }

  /** Says how it goes, or leaves with null. */
  say(saving: Saving | null): void {
    void this.loaded.then(() => {
      if (this.window.isDestroyed() || (!saving && !this.shown)) return;
      clearTimeout(this.leaving);
      if (saving) this.show();
      else this.leaving = setTimeout(() => this.hide(), LEAVE);
      this.window.webContents.send('saving', saving);
    });
  }

  private show(): void {
    if (this.shown) return;
    this.shown = true;
    this.window.setBounds(this.owner.getBounds());
    this.window.showInactive();
    if (MAC) this.window.setOpacity(1);
  }

  /** On macOS it stays there, only invisible, like the window of the pause menu. */
  private hide(): void {
    this.shown = false;
    if (this.window.isDestroyed()) return;
    if (MAC) this.window.setOpacity(0);
    else this.window.hide();
  }
}
