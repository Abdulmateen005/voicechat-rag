const MAX_PIECE = 160;  // characters per speech request, safely under the server limit

// Break a long sentence at commas, then spaces, so no piece exceeds MAX_PIECE
function breakLong(sentence) {
  const out = [];
  let rest = sentence.trim();
  while (rest.length > MAX_PIECE) {
    let cut = Math.max(
      rest.lastIndexOf(", ", MAX_PIECE),
      rest.lastIndexOf("; ", MAX_PIECE),
      rest.lastIndexOf(": ", MAX_PIECE)
    );
    if (cut < 40) cut = rest.lastIndexOf(" ", MAX_PIECE);
    if (cut < 1) cut = MAX_PIECE;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// Split on sentence ends (not decimals like 3.5), then pack pieces up to MAX_PIECE
export function splitChunks(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean).flatMap(breakLong);
  const pieces = [];
  for (const s of sentences) {
    const last = pieces.length - 1;
    if (last >= 0 && pieces[last].length + 1 + s.length <= MAX_PIECE) pieces[last] += " " + s;
    else pieces.push(s);
  }
  return pieces;
}

// Plays replies sentence by sentence. The next piece downloads while the current one plays.
export class Speaker {
  constructor(handlers = {}) {
    this.enabled = true;
    this.gen = 0;          // increases on every stop, so stale work is dropped
    this.queue = [];
    this.running = false;
    this.audio = null;
    this.cancelCurrent = null;  // resolves whatever is playing right now
    this.serverVoiceOffUntil = 0;  // time until which server voice is skipped after a limit error
    this.limited = false;
    this.onLimit = handlers.onLimit;      // called once when the daily limit is hit
    this.onRecover = handlers.onRecover;  // called when the server voice works again
  }

  speak(text) {
    this.stop();
    if (!this.enabled) return;
    this.queue = splitChunks(text);
    this.run();
  }

  stop() {
    this.gen += 1;
    this.queue = [];
    if (this.audio) {
      this.audio.pause();
      this.audio = null;
    }
    window.speechSynthesis?.cancel();
    const cancel = this.cancelCurrent;
    this.cancelCurrent = null;
    cancel?.();
  }

  async run() {
    if (this.running) return;
    this.running = true;
    const gen = this.gen;
    try {
      let pending = this.queue.length ? this.fetchPiece(this.queue.shift()) : null;
      while (pending) {
        const item = await pending;
        if (gen !== this.gen) break;
        pending = this.queue.length ? this.fetchPiece(this.queue.shift()) : null;
        await this.playItem(item);
        if (gen !== this.gen) break;
      }
    } finally {
      this.running = false;
      if (this.queue.length) this.run();  // a new reply arrived while this loop was ending
    }
  }

     fetchPiece(text) {
    if (Date.now() < this.serverVoiceOffUntil) {
      return Promise.resolve({ text, error: new Error("Server voice paused") });
    }
    return fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    })
      .then(async (res) => {
        if (!res.ok) {
          if (res.status === 429) {
            this.serverVoiceOffUntil = Date.now() + 10 * 60 * 1000;
            if (!this.limited) {
              this.limited = true;
              this.onLimit?.();
            }
          }
          throw new Error(`TTS ${res.status}`);
        }
        if (this.limited) {
          this.limited = false;
          this.onRecover?.();
        }
        return { text, blob: await res.blob() };
      })
      .catch((error) => ({ text, error }));
  }
  async playItem(item) {
    if (!item.error) {
      const ok = await this.playAudio(URL.createObjectURL(item.blob));
      if (ok) return;
      console.warn("Playback failed, using browser voice.");
    } else {
      console.warn("Server voice unavailable, using browser voice.", item.error.message);
    }
    await this.speakWithBrowser(item.text);
  }

  playAudio(url) {
    return new Promise((resolve) => {
      const audio = new Audio(url);
      this.audio = audio;
      const finish = (ok) => {
        URL.revokeObjectURL(url);
        if (this.audio === audio) this.audio = null;
        if (this.cancelCurrent === finish) this.cancelCurrent = null;
        resolve(ok);
      };
      this.cancelCurrent = finish;
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);
      audio.play().catch(() => finish(false));
    });
  }

  speakWithBrowser(text) {
    if (!window.speechSynthesis) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        if (this.cancelCurrent === done) this.cancelCurrent = null;
        resolve();
      };
      this.cancelCurrent = done;
      const u = new SpeechSynthesisUtterance(text);
      u.onend = done;
      u.onerror = done;
      speechSynthesis.speak(u);
    });
  }
}
