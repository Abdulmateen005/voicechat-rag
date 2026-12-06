import os
import shutil
import uuid
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, Response, UploadFile
from fastapi.staticfiles import StaticFiles
from groq import Groq
from pydantic import BaseModel

import db
import rag
import tts
from config import DATA_DIR
load_dotenv()
db.init_db()

UPLOAD_DIR = DATA_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend" / "dist"

app = FastAPI(title="Voice RAG")
stt = Groq()  # reads GROQ_API_KEY from the environment


class ConversationIn(BaseModel):
    document_id: int


class MessageIn(BaseModel):
    text: str


class TTSIn(BaseModel):
    text: str


@app.get("/api/documents")
def list_documents():
    return db.query("SELECT id, filename, chunk_count, created_at FROM documents ORDER BY id DESC")


@app.post("/api/documents")
def upload_document(file: UploadFile = File(...)):
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(400, "Only PDF files are supported")

    path = UPLOAD_DIR / f"{uuid.uuid4().hex}.pdf"
    with open(path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    doc_id = db.execute(
        "INSERT INTO documents (filename, path) VALUES (?, ?)", (file.filename, str(path))
    )
    try:
        chunks = rag.index_pdf(str(path), doc_id)
    except Exception as e:
        db.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
        os.remove(path)
        raise HTTPException(500, f"Failed to index PDF: {e}")

    db.execute("UPDATE documents SET chunk_count = ? WHERE id = ?", (chunks, doc_id))
    return {"id": doc_id, "filename": file.filename, "chunk_count": chunks}


@app.delete("/api/documents/{doc_id}")
def delete_document(doc_id: int):
    doc = db.query_one("SELECT * FROM documents WHERE id = ?", (doc_id,))
    if not doc:
        raise HTTPException(404, "Document not found")
    rag.delete_index(doc_id)
    db.execute("DELETE FROM documents WHERE id = ?", (doc_id,))  # cascades to chats
    if os.path.exists(doc["path"]):
        os.remove(doc["path"])
    return {"ok": True}


@app.post("/api/conversations")
def create_conversation(body: ConversationIn):
    if not db.query_one("SELECT id FROM documents WHERE id = ?", (body.document_id,)):
        raise HTTPException(404, "Document not found")
    conv_id = db.execute(
        "INSERT INTO conversations (document_id) VALUES (?)", (body.document_id,)
    )
    return {"id": conv_id, "document_id": body.document_id}


@app.get("/api/conversations/{conv_id}/messages")
def list_messages(conv_id: int):
    return db.query(
        "SELECT id, role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id",
        (conv_id,),
    )


@app.post("/api/conversations/{conv_id}/messages")
def send_message(conv_id: int, body: MessageIn):
    conv = db.query_one("SELECT * FROM conversations WHERE id = ?", (conv_id,))
    if not conv:
        raise HTTPException(404, "Conversation not found")
    text = body.text.strip()
    if not text:
        raise HTTPException(400, "Message is empty")

    history = db.query(
        "SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?",
        (conv_id, rag.MAX_HISTORY),
    )
    history.reverse()

    reply = rag.answer(conv["document_id"], text, history)

    db.execute(
        "INSERT INTO messages (conversation_id, role, content) VALUES (?, 'user', ?)",
        (conv_id, text),
    )
    db.execute(
        "INSERT INTO messages (conversation_id, role, content) VALUES (?, 'assistant', ?)",
        (conv_id, reply),
    )
    return {"reply": reply}


@app.post("/api/transcribe")
def transcribe(audio: UploadFile = File(...)):
    data = audio.file.read()
    result = stt.audio.transcriptions.create(
        file=(audio.filename or "speech.webm", data),
        model="whisper-large-v3-turbo",
    )
    return {"text": result.text.strip()}


@app.post("/api/tts")
def text_to_speech(body: TTSIn):
    text = body.text.strip()
    if not text:
        raise HTTPException(400, "Text is empty")
    try:
        audio = tts.synthesize(text)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except tts.VoiceLimitReached:
        raise HTTPException(429, "Daily voice limit reached")
    return Response(content=audio, media_type="audio/wav")


# Serve the frontend last so API routes take priority
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")