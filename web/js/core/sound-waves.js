// The typewriter's sounds, made from noise and sine waves. Each function returns samples from -1 to 1.

const TAU = Math.PI * 2;

function make(seconds, rate, sampleAt) {
  const samples = Float32Array.from({ length: Math.ceil(seconds * rate) }, (_, i) => sampleAt(i / rate));
  const loudest = samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const fade = Math.min(samples.length, Math.ceil(rate * 0.004)); // no click at the end
  return samples.map((value, i) => (value / loudest) * Math.min(1, (samples.length - 1 - i) / fade));
}

/** Noise with the hiss taken off: 0 leaves none of it, 1 leaves all. */
function noise(random, brightness) {
  let held = 0;
  return () => (held += (random() * 2 - 1 - held) * brightness);
}

const fall = (t, seconds) => (t < 0 ? 0 : Math.exp(-t / seconds));

/** The type bar hits the paper: a sharp tick, then the machine's body. */
export function keyWave(rate, random) {
  const tick = noise(random, 0.75);
  const body = 150 + random() * 60;
  const ring = 1900 + random() * 900;
  return make(0.09, rate, (t) => tick() * fall(t, 0.006)
    + 0.5 * Math.sin(TAU * body * t) * fall(t, 0.018)
    + 0.12 * Math.sin(TAU * ring * t) * fall(t, 0.012));
}

export function spaceWave(rate, random) {
  const thud = noise(random, 0.18);
  const body = 95 + random() * 25;
  return make(0.12, rate, (t) => 1.4 * thud() * fall(t, 0.016)
    + 0.6 * Math.sin(TAU * body * t) * fall(t, 0.03));
}

/** The carriage runs back over its teeth and stops. */
export function returnWave(rate, random) {
  const tooth = noise(random, 0.5);
  const stop = noise(random, 0.25);
  const gap = 0.02 + random() * 0.004;
  return make(0.36, rate, (t) => (t < 0.24 ? 0.35 * tooth() * fall(t % gap, 0.004) : 0)
    + 1.5 * stop() * fall(t - 0.25, 0.018)
    + (t > 0.25 ? 0.7 * Math.sin(TAU * 110 * t) * fall(t - 0.25, 0.03) : 0));
}

export function bellWave(rate, random) {
  const pitch = 2350 + random() * 40;
  return make(1.1, rate, (t) => Math.sin(TAU * pitch * t) * fall(t, 0.28)
    + 0.45 * Math.sin(TAU * pitch * 2.41 * t) * fall(t, 0.12)
    + 0.2 * Math.sin(TAU * pitch * 1.003 * t) * fall(t, 0.4));
}

/** Two clicks of the roller, with paper sliding over it. */
export function feedWave(rate, random) {
  const click = noise(random, 0.4);
  const slide = noise(random, 0.6);
  const second = 0.055 + random() * 0.02;
  return make(0.16, rate, (t) => click() * (fall(t, 0.005) + fall(t - second, 0.006))
    + 0.12 * slide() * Math.sin(Math.PI * Math.min(1, t / 0.16)));
}
