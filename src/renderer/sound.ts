export type Sound =
  | 'move'
  | 'row'
  | 'type'
  | 'delete'
  | 'open'
  | 'back'
  | 'launch'
  | 'return'
  | 'splash'
  | 'notice'
  | 'players'
  | 'welcome';

/** A note: frequency in hertz, start and length in seconds, and volume. */
type Note = [frequency: number, start: number, length: number, volume: number];

const SOUNDS: Record<Sound, Note[]> = {
  move: [[740, 0, 0.05, 0.3]],
  row: [[554, 0, 0.06, 0.36]],
  type: [[932, 0, 0.045, 0.27]],
  delete: [[415, 0, 0.06, 0.3]],
  open: [
    [523, 0, 0.12, 0.36],
    [784, 0.06, 0.2, 0.36],
  ],
  back: [
    [659, 0, 0.1, 0.3],
    [440, 0.06, 0.18, 0.3],
  ],
  launch: [
    [262, 0, 0.7, 0.42],
    [392, 0.07, 0.7, 0.36],
    [523, 0.14, 0.7, 0.33],
    [784, 0.21, 0.8, 0.27],
  ],
  splash: [
    [392, 0.04, 0.09, 0.225],
    [523, 0.13, 0.09, 0.225],
    [659, 0.22, 0.09, 0.225],
    [784, 0.31, 0.22, 0.247],
    [131, 0.8, 1.5, 0.675],
    [262, 0.8, 1.5, 0.337],
    [392, 0.84, 1.45, 0.247],
    [523, 0.88, 1.4, 0.225],
    [784, 0.92, 1.3, 0.135],
  ],
  notice: [
    [784, 0, 0.35, 0.2],
    [1175, 0.1, 0.6, 0.17],
  ],
  players: [
    [392, 0.08, 0.5, 0.2],
    [587, 0.18, 0.55, 0.2],
    [784, 0.28, 0.6, 0.18],
    [1175, 0.42, 0.9, 0.12],
  ],
  welcome: [
    [131, 0, 1.3, 0.4],
    [262, 0, 1.2, 0.26],
    [392, 0.06, 1.15, 0.22],
    [523, 0.13, 1.1, 0.2],
    [659, 0.2, 1.1, 0.18],
    [988, 0.3, 1.2, 0.1],
  ],
  return: [
    [523, 0, 0.3, 0.3],
    [392, 0.08, 0.4, 0.3],
  ],
};

const MUTED = 'muted';
let context: AudioContext | null = null;
let muted = localStorage.getItem(MUTED) === 'true';

/** Turns the sounds on or off, and returns whether they are off now. */
export function toggleMute(): boolean {
  muted = !muted;
  localStorage.setItem(MUTED, String(muted));
  return muted;
}

/** Opens the sound output, and waits until it has been running for some seconds. */
export async function wakeSound(seconds: number): Promise<void> {
  if (muted) return;
  context ??= new AudioContext({ latencyHint: 'interactive' });
  while (context.currentTime < seconds) await new Promise((resolve) => setTimeout(resolve, 20));
}

/** Plays a soft synthesized sound. Repeated ones are quieter. */
export function play(sound: Sound, repeated = false): void {
  if (muted) return;
  context ??= new AudioContext({ latencyHint: 'interactive' });
  const now = context.currentTime + 0.005;
  for (const [frequency, start, length, volume] of SOUNDS[sound]) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const at = now + start;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, at);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume * (repeated ? 0.45 : 1), at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + length + 0.02);
  }
}
