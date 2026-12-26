import { useEffect, useState } from 'react';

let signedIn: Promise<string | null> | undefined;
/** The signed-in Google account on the hosted copy (see middleware.js); null on this machine, where there is no sign-in. */
export function useAccount() {
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    signedIn ||= fetch('/auth/me').then(r => (r.ok ? r.json() : null)).then(j => j?.email || null).catch(() => null);
    let live = true;
    signedIn.then(e => { if (live) setEmail(e); });
    return () => { live = false; };
  }, []);
  return email;
}
