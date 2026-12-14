// Anna ovulating every day: every day of the cycle counts as fertile.
const NORMAL = [3, 4];

export async function activate() {
  const cycle = await import(new URL('js/cycle.js', document.baseURI).href);
  const days = cycle.OVULATION_DAYS;
  days.splice(0, days.length, ...Array.from({ length: cycle.CYCLE_LEN }, (_, i) => i));
  return () => { days.splice(0, days.length, ...NORMAL); };
}
