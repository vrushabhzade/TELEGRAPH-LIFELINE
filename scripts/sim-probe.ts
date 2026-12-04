// Developer probe: prints decode results across SNR, drift, and distortion. Not part of the test suite.
import { EXAMPLES, SPEED_IDS } from '../src/core/generated/protocol.ts';
import { noiseLevelForSnr, simulateChannel } from '../src/sim/simulate.ts';

const header = EXAMPLES[0]!.fields;
const seeds = Number(process.argv[2] ?? 10);

function row(label: string, run: (seed: number) => ReturnType<typeof simulateChannel>) {
  let ok = 0;
  let ber = 0;
  let frames = 0;
  const t0 = performance.now();
  for (let s = 1; s <= seeds; s++) {
    const r = run(s);
    if (r.success) ok++;
    ber += r.bitErrorRate;
    frames += r.framesDetected;
  }
  const ms = (performance.now() - t0) / seeds;
  console.log(`${label.padEnd(36)} success ${ok}/${seeds}  BER ${(ber / seeds).toExponential(1)}  frames ${frames}  ${ms.toFixed(0)} ms/run`);
}

for (const speed of SPEED_IDS) {
  for (const snr of [20, 10, 0, -10, -15, -18, -20]) {
    row(`${speed} snr ${snr}`, (seed) => simulateChannel({ header, noiseLevel: noiseLevelForSnr(snr), distortion: 0, speed, seed }));
  }
  for (const ppm of [-10000, -5000, -1000, 1000, 5000, 10000]) {
    row(`${speed} drift ${ppm}`, (seed) => simulateChannel({ header, noiseLevel: noiseLevelForSnr(10), distortion: 0, speed, seed, driftPpm: ppm }));
    row(`${speed} drift ${ppm} no tracking`, (seed) =>
      simulateChannel({ header, noiseLevel: noiseLevelForSnr(10), distortion: 0, speed, seed, driftPpm: ppm, tracking: false }),
    );
  }
  for (const d of [0.5, 1]) {
    row(`${speed} distortion ${d}`, (seed) => simulateChannel({ header, noiseLevel: noiseLevelForSnr(10), distortion: d, speed, seed }));
  }
}
