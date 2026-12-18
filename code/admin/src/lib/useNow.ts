import { useEffect, useState } from 'react';

/** The current time, refreshed every `everyMs` (a minute by default), so "waiting 12 min" keeps counting while a page stays open. */
export function useNow(everyMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, everyMs);
    return () => {
      clearInterval(timer);
    };
  }, [everyMs]);
  return now;
}
