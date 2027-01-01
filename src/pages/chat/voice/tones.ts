// Call sounds made on the spot with WebAudio, so there are no audio assets to
// ship (or for a filter to match). One shared context, created on first use.
let context: AudioContext | null = null;

function ctx(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume().catch(() => {});
  return context;
}

function beep(audio: AudioContext, at: number, frequency: number, duration: number, gain = 0.06) {
  const osc = audio.createOscillator();
  const level = audio.createGain();
  osc.type = "sine";
  osc.frequency.value = frequency;
  level.gain.setValueAtTime(0, at);
  level.gain.linearRampToValueAtTime(gain, at + 0.01);
  level.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  osc.connect(level).connect(audio.destination);
  osc.start(at);
  osc.stop(at + duration + 0.02);
}

export type Tone = "join" | "leave" | "mute" | "unmute" | "ring" | "message";

const NOTES: Record<Tone, [number, number][]> = {
  join: [[523, 0], [784, 0.09]],
  leave: [[784, 0], [523, 0.09]],
  mute: [[440, 0]],
  unmute: [[660, 0]],
  ring: [[880, 0], [660, 0.18], [880, 0.36], [660, 0.54]],
  // a quick rising blip for a DM or a mention
  message: [[988, 0], [1319, 0.06]],
};

/** Loudness per sound: the ring has to carry across a room; the rest are short UI blips. */
const GAIN: Partial<Record<Tone, number>> = { ring: 0.16, message: 0.09 };

export function tone(kind: Tone): void {
  const audio = ctx();
  if (!audio) return;
  const start = audio.currentTime + 0.01;
  for (const [frequency, offset] of NOTES[kind]) beep(audio, start + offset, frequency, kind === "ring" ? 0.16 : 0.12, GAIN[kind]);
}

// Browsers keep audio off until the page is pressed or typed in, and a ring or
// ping arrives with no press of its own; starting the context on the first
// press after the chat loads lets them play later.
const warm = () => void ctx();
window.addEventListener("pointerdown", warm, { once: true, capture: true });
window.addEventListener("keydown", warm, { once: true, capture: true });
