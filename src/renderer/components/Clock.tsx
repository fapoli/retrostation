import { useEffect, useState } from 'react';

const time = (): string =>
  new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** The time of the computer. */
export function Clock() {
  const [now, setNow] = useState(time);
  useEffect(() => {
    const timer = setInterval(() => setNow(time()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [clock, half] = now.split(/\s/);
  return (
    <time>
      {clock} <small>{half}</small>
    </time>
  );
}
