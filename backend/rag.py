import re
from dotenv import load_dotenv
load_dotenv()

import chromadb
from chromadb.utils.embedding_functions import DefaultEmbeddingFunction
from langchain_community.document_loaders import PyPDFLoader
from langchain_community.retrievers import BM25Retriever
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_chroma import Chroma
from langchain_groq import ChatGroq
from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings
from langchain_core.messages import SystemMessage, HumanMessage, AIMessage

MAX_HISTORY = 6
TOP_K = 4
RRF_K = 60  # standard constant for Reciprocal Rank Fusion


class ChromaEmbeddings(Embeddings):
    """Chroma's bundled all-MiniLM-L6-v2 model, without PyTorch."""

    def __init__(self):
        self.fn = DefaultEmbeddingFunction()

    def embed_documents(self, texts):
        return [[float(x) for x in v] for v in self.fn(texts)]

    def embed_query(self, text):
        return [float(x) for x in self.fn([text])[0]]


embeddings = ChromaEmbeddings()
llm = ChatGroq(model="openai/gpt-oss-120b", temperature=0.3)
chroma_client = chromadb.PersistentClient(path="data/chroma")

SYSTEM = (
    "You are a helpful voice assistant that answers questions about a document. "
    "Use the document context when it is relevant. If the context doesn't contain "
    "the answer, say so briefly. Keep replies to two or three short sentences. "
    "Don't use markdown, lists, or emojis, since replies may be read aloud."
)

_bm25_cache = {}  # doc_id -> BM25Retriever, built once per document


def _collection_name(doc_id):
    return f"doc_{doc_id}"


def _store(doc_id):
    return Chroma(
        client=chroma_client,
        collection_name=_collection_name(doc_id),
        embedding_function=embeddings,
    )


def _tokenize(text):
    # Lowercase and split on word characters so "Q3," and "q3" match
    return re.findall(r"\w+", text.lower())


def _load_chunks(doc_id):
    """Read the stored chunks back from Chroma, for the keyword index."""
    try:
        data = _store(doc_id)._collection.get(include=["documents", "metadatas"])
    except Exception:
        return []
    return [
        Document(page_content=text, metadata=meta or {})
        for text, meta in zip(data["documents"], data["metadatas"])
    ]


def _bm25(doc_id):
    if doc_id not in _bm25_cache:
        chunks = _load_chunks(doc_id)
        if not chunks:
            return None
        _bm25_cache[doc_id] = BM25Retriever.from_documents(
            chunks, k=TOP_K, preprocess_func=_tokenize
        )
    return _bm25_cache[doc_id]


def index_pdf(pdf_path, doc_id):
    docs = PyPDFLoader(pdf_path).load()
    chunks = RecursiveCharacterTextSplitter(
        chunk_size=800, chunk_overlap=100
    ).split_documents(docs)
    if chunks:
        _store(doc_id).add_documents(chunks)
    _bm25_cache.pop(doc_id, None)  # rebuild keyword index on next question
    return len(chunks)


def delete_index(doc_id):
    try:
        chroma_client.delete_collection(_collection_name(doc_id))
    except Exception:
        pass  # collection may never have been created
    _bm25_cache.pop(doc_id, None)


def hybrid_search(doc_id, question, k=TOP_K):
    """Combine vector and keyword rankings with Reciprocal Rank Fusion."""
    vector_docs = _store(doc_id).similarity_search(question, k=k)

    bm25 = _bm25(doc_id)
    keyword_docs = bm25.invoke(question) if bm25 else []

    # Score each chunk by its rank in each list. Key by text, since the
    # two retrievers return separate Document objects for the same chunk.
    scores, by_text = {}, {}
    for ranked in (vector_docs, keyword_docs):
        for rank, doc in enumerate(ranked):
            key = doc.page_content
            by_text[key] = doc
            scores[key] = scores.get(key, 0.0) + 1.0 / (RRF_K + rank + 1)

    best = sorted(scores, key=scores.get, reverse=True)[:k]
    return [by_text[key] for key in best]


def answer(doc_id, question, history):
    docs = hybrid_search(doc_id, question)
    context = "\n\n".join(d.page_content for d in docs)

    # Trim history to the last messages and make sure it starts with a user message
    history = history[-MAX_HISTORY:]
    while history and history[0]["role"] != "user":
        history = history[1:]

    messages = [SystemMessage(content=f"{SYSTEM}\n\nDocument context:\n{context}")]
    for m in history:
        cls = HumanMessage if m["role"] == "user" else AIMessage
        messages.append(cls(content=m["content"]))
    messages.append(HumanMessage(content=question))

    return llm.invoke(messages).content