import { useEffect, useRef, useState } from "react";
import { api, postJSON } from "./api";
import { Speaker } from "./speaker";
import { createRecorder } from "./recorder";
import Sidebar from "./components/Sidebar";
import ChatPanel from "./components/ChatPanel";
import Composer from "./components/Composer";

const PENDING_ID = "pending";
const newId = () => crypto.randomUUID();

export default function App() {
  const [docs, setDocs] = useState(null);
  const [doc, setDoc] = useState(null);
  const [conv, setConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [upload, setUpload] = useState({ busy: false, message: "" });
  const [asking, setAsking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [speakOn, setSpeakOn] = useState(true);
  const [voiceLimit, setVoiceLimit] = useState(false);
  const [error, setError] = useState("");

  const speakerRef = useRef(null);
  const recorderRef = useRef(null);
  if (!speakerRef.current) speakerRef.current = new Speaker({
    onLimit: () => setVoiceLimit(true),
    onRecover: () => setVoiceLimit(false),
  });
  if (!recorderRef.current) recorderRef.current = createRecorder();
  const speaker = speakerRef.current;
  const recorder = recorderRef.current;

  useEffect(() => {
    speaker.enabled = speakOn;
    if (!speakOn) speaker.stop();
  }, [speakOn, speaker]);

  useEffect(() => {
    loadDocs();
  }, []);

  async function loadDocs() {
    try {
      setDocs(await api("/api/documents"));
    } catch (e) {
      setError(`Could not load documents. ${e.message}`);
    }
  }

  async function openDoc(d) {
    setError("");
    speaker.stop();
    try {
      const c = await postJSON("/api/conversations", { document_id: d.id });
      setDoc(d);
      setConv(c);
      setMessages([]);
    } catch (e) {
      setError(`Could not open ${d.filename}. ${e.message}`);
    }
  }

  async function uploadFile(file) {
    setError("");
    setUpload({ busy: true, message: "Indexing. This can take a moment." });
    const fd = new FormData();
    fd.append("file", file);
    try {
      const d = await api("/api/documents", { method: "POST", body: fd });
      setUpload({ busy: false, message: `Indexed ${d.chunk_count} chunks from ${d.filename}.` });
      await loadDocs();
      await openDoc(d);
    } catch (e) {
      setUpload({ busy: false, message: `Upload failed. ${e.message}. Try a text based PDF.` });
    }
  }

  async function removeDoc(d) {
    if (!window.confirm(`Delete ${d.filename} and its chats?`)) return;
    try {
      await api(`/api/documents/${d.id}`, { method: "DELETE" });
      if (doc?.id === d.id) {
        speaker.stop();
        setDoc(null);
        setConv(null);
        setMessages([]);
      }
      await loadDocs();
    } catch (e) {
      setError(`Could not delete ${d.filename}. ${e.message}`);
    }
  }

  async function ask(text) {
    if (!conv || asking) return;
    speaker.stop();
    setError("");
    setAsking(true);
    setMessages((m) => [
      ...m,
      { id: newId(), role: "user", content: text },
      { id: PENDING_ID, role: "pending" },
    ]);
    try {
      const { reply } = await postJSON(`/api/conversations/${conv.id}/messages`, { text });
      setMessages((m) =>
        m.map((x) => (x.id === PENDING_ID ? { id: newId(), role: "assistant", content: reply } : x))
      );
      speaker.speak(reply);
    } catch (e) {
      setMessages((m) => m.filter((x) => x.id !== PENDING_ID));
      setError(`No answer came back. ${e.message}`);
    } finally {
      setAsking(false);
    }
  }

  async function toggleMic() {
    if (recording) {
      recorder.stop();
      return;
    }
    speaker.stop();
    setError("");
    setRecording(true);
    try {
      const blob = await recorder.start();
      setRecording(false);
      if (blob.size === 0) return;
      const fd = new FormData();
      fd.append("audio", blob, "speech.webm");
      const { text } = await api("/api/transcribe", { method: "POST", body: fd });
      if (text) ask(text);
      else setError("I did not catch that. Try again.");
    } catch (e) {
      setRecording(false);
      setError(`Microphone or transcription failed. ${e.message}`);
    }
  }

  return (
    <div className="app">
      <a className="skip-link" href="#workspace">Skip to chat</a>
      <Sidebar
        docs={docs}
        activeId={doc?.id}
        upload={upload}
        onUpload={uploadFile}
        onOpen={openDoc}
        onDelete={removeDoc}
      />
      <main className="workspace" id="workspace">
        <header className="workspace-header">
          <h1 className="heading-6 truncate">{doc ? doc.filename : "Upload a PDF to start"}</h1>
          <label className="toggle body-6">
            <input
              type="checkbox"
              checked={speakOn}
              onChange={(e) => setSpeakOn(e.target.checked)}
            />
            Speak replies
          </label>
        </header>

        <ChatPanel doc={doc} messages={messages} />

        {voiceLimit && (
          <p className="notice body-6" role="status">
            Daily voice limit reached. Replies are read in your browser's voice until it resets.
          </p>
        )}

        {error && <p className="error body-6" role="alert">{error}</p>}

        <Composer
          disabled={!conv}
          asking={asking}
          recording={recording}
          onMic={toggleMic}
          onSend={ask}
        />
      </main>
    </div>
  );
}
