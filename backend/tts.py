import groq
from groq import Groq

TTS_MODEL = "canopylabs/orpheus-v1-english"
TTS_VOICE = "austin"   # other English voices: autumn, diana, hannah, daniel, troy
MAX_CHARS = 200        # Orpheus accepts short inputs per request
CACHE_LIMIT = 100

_client = None
_cache = {}  # text -> wav bytes, so repeated sentences cost no quota


class VoiceLimitReached(Exception):
    pass


def synthesize(text):
    global _client
    text = text.strip()
    if len(text) > MAX_CHARS:
        raise ValueError(f"Text is {len(text)} characters. The limit is {MAX_CHARS} per request.")
    if text in _cache:
        return _cache[text]
    if _client is None:
        _client = Groq()
    try:
        resp = _client.audio.speech.create(
            model=TTS_MODEL,
            voice=TTS_VOICE,
            input=text,
            response_format="wav",
        )
    except groq.RateLimitError as e:
        raise VoiceLimitReached(str(e))
    audio = resp.read()
    if len(_cache) >= CACHE_LIMIT:
        _cache.pop(next(iter(_cache)))
    _cache[text] = audio
    return audio