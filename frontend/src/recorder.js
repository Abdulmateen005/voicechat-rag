// Records from the microphone and stops after the speaker goes quiet
export function createRecorder({ silenceMs = 1500, threshold = 0.02, maxMs = 20000 } = {}) {
  let rec = null;
  let ctx = null;
  let stream = null;
  let timer = null;

  function stop() {
    if (rec && rec.state === "recording") rec.stop();
  }

  // Resolves with the audio Blob once recording stops
  async function start() {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => chunks.push(e.data);

    ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);

    const startedAt = Date.now();
    let heard = false;
    let silentSince = null;

    timer = setInterval(() => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) {
        const x = (v - 128) / 128;
        sum += x * x;
      }
      const volume = Math.sqrt(sum / buf.length);
      const now = Date.now();
      if (volume > threshold) {
        heard = true;
        silentSince = null;
      } else if (heard) {
        if (silentSince === null) silentSince = now;
        if (now - silentSince > silenceMs) stop();
      }
      if (now - startedAt > maxMs) stop();
    }, 100);

    return new Promise((resolve) => {
      rec.onstop = () => {
        clearInterval(timer);
        ctx.close();
        stream.getTracks().forEach((t) => t.stop());
        resolve(new Blob(chunks, { type: rec.mimeType }));
      };
      rec.start();
    });
  }

  return { start, stop };
}
