import { useEffect, useRef } from "react";

export default function ChatPanel({ doc, messages }) {
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  if (!doc) {
    return (
      <section className="empty-state">
        <h2 className="heading-5">Ready when you are</h2>
        <p className="body-3 muted">
          Upload a document from the sidebar. Then ask a question by typing or with the microphone,
          and the answer comes back as text and speech.
        </p>
      </section>
    );
  }

  if (messages.length === 0) {
    return (
      <section className="empty-state">
        <h2 className="heading-5">Ask about {doc.filename}</h2>
        <p className="body-3 muted">
          Answers come from the document. If it does not cover your question, the assistant says so.
        </p>
      </section>
    );
  }

  return (
    <section className="messages" aria-live="polite">
      {messages.map((m) =>
        m.role === "pending" ? (
          <div key={m.id} className="bubble assistant" aria-label="Thinking">
            <div className="skeleton">
              <span /><span />
            </div>
          </div>
        ) : (
          <div key={m.id} className={`bubble body-3 ${m.role}`}>
            {m.content}
          </div>
        )
      )}
      <div ref={endRef} />
    </section>
  );
}
