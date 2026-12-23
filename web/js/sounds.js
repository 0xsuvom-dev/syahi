// Plays the typewriter's sounds. The browser allows sound only after the first click or key press.

import * as waves from "./core/sound-waves.js";

const KINDS = { // how many versions of each, and how loud
  key: [waves.keyWave, 6, 0.3],
  space: [waves.spaceWave, 3, 0.26],
  return: [waves.returnWave, 2, 0.3],
  bell: [waves.bellWave, 1, 0.12],
  feed: [waves.feedWave, 3, 0.16],
};

export function createSounds() {
  let audio = null;
  let ready = null;
  let last = null;

  function prepare() {
    audio = new AudioContext();
    ready = Object.fromEntries(Object.entries(KINDS).map(([kind, [wave, count]]) => [kind,
      Array.from({ length: count }, () => {
        const samples = wave(audio.sampleRate, Math.random);
        const buffer = audio.createBuffer(1, samples.length, audio.sampleRate);
        buffer.copyToChannel(samples, 0);
        return buffer;
      })]));
  }

  return {
    muted: false,
    play(kind, loudness = 1) {
      if (this.muted) return;
      if (!audio) prepare();
      if (audio.state !== "running") audio.resume().catch(() => {});
      const choices = ready[kind].filter((buffer) => buffer !== last || ready[kind].length === 1);
      const source = audio.createBufferSource();
      source.buffer = last = choices[Math.floor(Math.random() * choices.length)];
      source.playbackRate.value = 0.96 + Math.random() * 0.08;
      const gain = audio.createGain();
      gain.gain.value = KINDS[kind][2] * loudness * (0.85 + Math.random() * 0.15);
      source.connect(gain).connect(audio.destination);
      source.start();
    },
  };
}
