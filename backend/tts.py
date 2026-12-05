from groq import Groq

TTS_MODEL = "canopylabs/orpheus-v1-english"
TTS_VOICE = "austin"   # other English voices: autumn, diana, hannah, daniel, troy
MAX_CHARS = 1500       # Orpheus accepts short inputs per request

_client = None


def synthesize(text):
    global _client
    text = text.strip()
    if len(text) > MAX_CHARS:
        raise ValueError(f"Text is {len(text)} characters. The limit is {MAX_CHARS} per request.")
    if _client is None:
        _client = Groq()
    resp = _client.audio.speech.create(
        model=TTS_MODEL,
        voice=TTS_VOICE,
        input=text,
        response_format="wav",
    )
    return resp.read()