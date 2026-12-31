import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Saving } from '../shared.ts';
import { Fade } from './components/Fade.tsx';
import { SavingNotice } from './components/Notices.tsx';

/** What is said over the game while the moment is saved, in a window of its own. */
function SavingCorner() {
  const [saving, setSaving] = useState<Saving | null>(null);
  useEffect(() => {
    window.retrostation.onSaving(setSaving);
  }, []);
  return (
    <div id="notices" role="status">
      <Fade id={saving && 'saving'} value={saving}>
        {(now, leaving) => <SavingNotice saving={now!} leaving={leaving} />}
      </Fade>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<SavingCorner />);
