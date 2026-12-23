// The microphone. It is opened for each recording and closed straight after.

import { meterLevel, WAV_RATE } from "./wav.js";

const REASONS = { NotAllowedError: "mic-blocked", NotFoundError: "mic-missing" };

const micError = (error) =>
  Object.assign(new Error("microphone"), { code: REASONS[error?.name] ?? "mic-failed" });

function openMicrophone() {
  if (!navigator.mediaDevices) throw micError();
  return navigator.mediaDevices.getUserMedia({
    // Automatic gain would even out loud and quiet words, which voice ink needs to tell apart.
    audio: { autoGainControl: false, echoCancellation: false, noiseSuppression: true },
  });
}

const stopTracks = (stream) => stream?.getTracks().forEach((track) => track.stop());

/** Ask for permission once, from the welcome screen. */
export async function askForMicrophone() {
  try {
    stopTracks(await openMicrophone());
  } catch (error) {
    throw micError(error);
  }
}

/** onLevel(0 to 1) is called about 20 times a second while recording. */
export function createRecorder({ onLevel }) {
  let current = null; // { context, stream, blocks }

  function close(recording) {
    stopTracks(recording.stream);
    if (recording.context.state !== "closed") recording.context.close();
    if (current === recording) current = null;
  }

  /** Resolves when sound is really arriving. */
  async function start() {
    const recording = { context: new AudioContext(), stream: null, blocks: [] };
    current = recording;
    try {
      const { context, blocks } = recording;
      [recording.stream] = await Promise.all([
        openMicrophone(),
        context.audioWorklet.addModule("/js/recorder-worklet.js"),
      ]);
      if (current !== recording) return close(recording); // cancelled while opening
      await context.resume();
      const node = new AudioWorkletNode(context, "syahi-recorder", { numberOfOutputs: 0 });
      const firstSound = new Promise((resolve) => {
        node.port.onmessage = ({ data }) => {
          blocks.push(data);
          if (current === recording) onLevel(meterLevel(data));
          resolve();
        };
      });
      context.createMediaStreamSource(recording.stream).connect(node);
      await firstSound;
    } catch (error) {
      close(recording);
      throw micError(error);
    }
  }

  /** Close the microphone and return the sound at 16 kHz. */
  async function stop() {
    const recording = current;
    const { sampleRate } = recording.context;
    await new Promise((resolve) => setTimeout(resolve, 60)); // let the last block arrive
    close(recording);
    return resample(recording.blocks, sampleRate);
  }

  return { start, stop, cancel: () => current && close(current) };
}

async function resample(blocks, rate) {
  const length = blocks.reduce((total, block) => total + block.length, 0);
  if (!length) return new Float32Array();
  const offline = new OfflineAudioContext(1, Math.ceil((length * WAV_RATE) / rate), WAV_RATE);
  const sound = offline.createBuffer(1, length, rate);
  let at = 0;
  for (const block of blocks) {
    sound.copyToChannel(block, 0, at);
    at += block.length;
  }
  const source = offline.createBufferSource();
  source.buffer = sound;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}
