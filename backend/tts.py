from groq import Groq

TTS_MODEL = "canopylabs/orpheus-v1-english"
TTS_VOICE = "austin"   # other English voices: autumn, diana, hannah, daniel, troy
MAX_CHARS = 200        # Orpheus accepts short inputs per request, so we send sentences

_client = None


def synthesize(text):
    global _client
    if _client is None:
        _client = Groq()
    resp = _client.audio.speech.create(
        model=TTS_MODEL,
        voice=TTS_VOICE,
        input=text.strip()[:MAX_CHARS],
        response_format="wav",
    )
    return resp.read()