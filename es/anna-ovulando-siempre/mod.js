// Anna ovulando todos los días: todos los días del ciclo cuentan como fértiles.
const NORMAL = [3, 4];

export async function activate() {
  const ciclo = await import(new URL('js/cycle.js', document.baseURI).href);
  const dias = ciclo.OVULATION_DAYS;
  dias.splice(0, dias.length, ...Array.from({ length: ciclo.CYCLE_LEN }, (_, i) => i));
  return () => { dias.splice(0, dias.length, ...NORMAL); };
}
