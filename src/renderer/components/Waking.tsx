/** Covers the picture with a spinner while the gamepad comes back after sleeping. */
export function Waking({ waking }: { waking: boolean }) {
  return (
    <div id="waking" className={waking ? 'on' : undefined}>
      <img src="assets/spinner.png" alt="" />
    </div>
  );
}
