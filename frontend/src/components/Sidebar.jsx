import { useRef } from "react";
import { FileText, Plus, X } from "@phosphor-icons/react";

const ACCEPTED = ".pdf,.docx,.txt,.md";

export default function Sidebar({ docs, activeId, upload, onUpload, onOpen, onDelete }) {
  const fileInput = useRef(null);

  function handleFile(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) onUpload(file);
  }

  return (
    <aside className="sidebar" aria-label="Documents">
      <h2 className="heading-6">Documents</h2>

      <button
        type="button"
        className="button primary"
        onClick={() => fileInput.current.click()}
        disabled={upload.busy}
      >
        <Plus size={16} weight="bold" /> Upload file
      </button>
      <input ref={fileInput} type="file" accept={ACCEPTED} hidden onChange={handleFile} />
      <p className="caption-5 muted">PDF, DOCX, TXT, or MD</p>

      {upload.message && <p className="caption-1 muted" role="status">{upload.message}</p>}

      {docs === null && (
        <div className="skeleton" aria-label="Loading documents">
          <span /><span /><span />
        </div>
      )}

      {docs?.length === 0 && (
        <p className="body-6 muted">No documents yet. Upload a file to begin.</p>
      )}

      {docs?.length > 0 && (
        <ul className="doc-list">
          {docs.map((d) => (
            <li key={d.id} className={`doc ${d.id === activeId ? "active" : ""}`}>
              <button
                type="button"
                className="doc-open"
                onClick={() => onOpen(d)}
                aria-current={d.id === activeId ? "true" : undefined}
              >
                <FileText size={20} aria-hidden="true" />
                <span className="doc-text">
                  <span className="body-5 truncate">{d.filename}</span>
                  <span className="caption-5 muted">{d.chunk_count} chunks</span>
                </span>
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Delete ${d.filename}`}
                onClick={() => onDelete(d)}
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}