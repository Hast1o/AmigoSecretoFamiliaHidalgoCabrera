export type Pair = { giver_id: string; receiver_id: string };

function cryptoRand(n: number): number {
  // Entero uniforme en [0, n) sin sesgo de módulo.
  const max = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < max) return buf[0] % n;
  }
}

/** Baraja y forma un anillo: un único ciclo, nadie se toca a sí mismo. */
export function drawPairs(ids: string[], rand: (n: number) => number = cryptoRand): Pair[] {
  if (ids.length < 3) throw new Error("Se necesitan al menos 3 participantes");
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.map((giver, k) => ({ giver_id: giver, receiver_id: a[(k + 1) % a.length] }));
}
