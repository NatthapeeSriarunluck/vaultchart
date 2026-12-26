/** An answer of the server. One that says what went wrong is thrown, as a failed request is. */
export async function getJSON(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(120_000) }), j = await r.json();      // longer than the server takes even while the sites it reads are down, so only a lost request ends here and the next one can be made
  if (j && j.error) throw new Error(j.error);
  return j;
}
