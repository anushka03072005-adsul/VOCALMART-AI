"""Audio preprocessing for speech recognition, using librosa."""

import io

import numpy as np

SAMPLE_RATE = 16_000  # what Whisper expects
MAX_SECONDS = 30
MIN_SECONDS = 0.3
SILENCE_RMS = 1e-3  # below this the recording is effectively silent


class AudioError(ValueError):
    pass


def load_audio(data: bytes) -> np.ndarray:
    """Decode WAV/FLAC/OGG bytes into mono float32 at 16 kHz, trimmed and normalised."""
    import librosa
    import soundfile as sf

    if not data:
        raise AudioError("No audio received")
    try:
        audio, sr = sf.read(io.BytesIO(data), dtype="float32", always_2d=False)
    except Exception as e:  # soundfile raises several error types
        raise AudioError("Unsupported audio format. Send WAV, FLAC or OGG audio.") from e

    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    if sr != SAMPLE_RATE:
        audio = librosa.resample(audio, orig_sr=sr, target_sr=SAMPLE_RATE)
    if len(audio) > MAX_SECONDS * SAMPLE_RATE:
        raise AudioError(f"Audio is too long. Keep commands under {MAX_SECONDS} seconds.")

    if float(np.sqrt(np.mean(audio**2))) < SILENCE_RMS:
        raise AudioError("I didn't hear anything. Please try speaking again.")

    # Remove leading/trailing silence, then peak-normalise quiet recordings.
    trimmed, _ = librosa.effects.trim(audio, top_db=30)
    if len(trimmed) < MIN_SECONDS * SAMPLE_RATE:
        raise AudioError("I didn't hear anything. Please try speaking again.")
    peak = float(np.max(np.abs(trimmed)))
    if peak > 0:
        trimmed = trimmed / peak * 0.95
    return trimmed.astype(np.float32)
