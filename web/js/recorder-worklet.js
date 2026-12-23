// Runs on the browser's audio thread and passes the microphone's sound to recorder.js.

registerProcessor("syahi-recorder", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(2048);
    this.filled = 0;
  }

  process([input]) {
    const sound = input[0];
    if (!sound) return true;
    if (this.filled + sound.length > this.block.length) {
      this.port.postMessage(this.block.slice(0, this.filled));
      this.filled = 0;
    }
    this.block.set(sound, this.filled);
    this.filled += sound.length;
    return true;
  }
});
