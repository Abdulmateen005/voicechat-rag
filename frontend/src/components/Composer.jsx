import { useState } from "react";
import { Microphone, PaperPlaneRight, Stop } from "@phosphor-icons/react";

export default function Composer({ disabled, asking, recording, onMic, onSend }) {
  const [text, setText] = useState("");

  function submit(e) {
    e.preventDefault();
    const q = text.trim();
    if (!q) return;
    setText("");
    onSend(q);
  }

  return (
    <form className="composer" onSubmit={submit}>
      <button
        type="button"
        className={`icon-button round ${recording ? "recording" : ""}`}
        onClick={onMic}
        disabled={disabled || asking}
        aria-label={recording ? "Stop recording" : "Start recording"}
        title={recording ? "Stop recording" : "Start recording"}
      >
        {recording ? <Stop size={20} weight="fill" /> : <Microphone size={20} />}
      </button>

      <input
        className="composer-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={recording ? "Listening" : "Type or speak your question"}
        disabled={disabled || asking || recording}
        aria-label="Your question"
      />

      <button
        type="submit"
        className="button primary"
        disabled={disabled || asking || !text.trim()}
      >
        <PaperPlaneRight size={16} weight="bold" /> Send
      </button>
    </form>
  );
}
