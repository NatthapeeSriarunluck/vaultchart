/** An answer of the server. One that says what went wrong is thrown, as a failed request is. */
export async function getJSON(url: string) {
  const r = await fetch(url), j = await r.json();
  if (j && j.error) throw new Error(j.error);
  return j;
}
