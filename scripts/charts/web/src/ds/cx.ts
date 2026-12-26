// The class names of an element, and the colour of a gain or a loss.
export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');
export const tone = (v: number | null | undefined) => (v == null ? '' : v > 1e-9 ? 'up' : v < -1e-9 ? 'down' : '');
