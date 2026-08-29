import json
import math
import os
import struct
import sys
import threading
from array import array
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from vosk import KaldiRecognizer, Model, SetLogLevel


MODEL_PATH = os.environ.get("VOSK_MODEL_PATH", "/models/vosk-model-small-en-us-0.15")
PORT = int(os.environ.get("SPEECH_WORKER_PORT", "8081"))
MAX_AUDIO_BYTES = 1_500_000
MAX_CONCURRENCY = int(os.environ.get("SPEECH_WORKER_MAX_CONCURRENCY", "2"))

SetLogLevel(-1)
MODEL = Model(MODEL_PATH)
TRANSCRIPTION_SLOTS = threading.BoundedSemaphore(MAX_CONCURRENCY)


def percentile(values, fraction):
    if not values:
        return 0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round((len(ordered) - 1) * fraction)))
    return ordered[index]


def analyze_audio(samples, sample_rate):
    frame_samples = max(1, round(sample_rate * 0.02))
    energies = []
    for offset in range(0, len(samples), frame_samples):
        frame = samples[offset:offset + frame_samples]
        if not frame:
            continue
        energies.append(math.sqrt(sum(sample * sample for sample in frame) / len(frame)))

    peak_energy = max(energies, default=0)
    noise_floor = percentile(energies, 0.2)
    speech_threshold = max(220, noise_floor * 2.4, peak_energy * 0.1)
    speech_frames = [energy >= speech_threshold for energy in energies]
    expanded = speech_frames[:]
    for index, active in enumerate(speech_frames):
        if active:
            for nearby in range(max(0, index - 2), min(len(expanded), index + 3)):
                expanded[nearby] = True

    pause_frames = max(1, round(0.48 / 0.02))
    first_speech = next((index for index, active in enumerate(expanded) if active), None)
    last_speech = next((len(expanded) - 1 - index for index, active in enumerate(reversed(expanded)) if active), None)
    pause_count = 0
    if first_speech is not None and last_speech is not None:
        gap = 0
        for active in expanded[first_speech:last_speech + 1]:
            if active:
                if gap >= pause_frames:
                    pause_count += 1
                gap = 0
            else:
                gap += 1

    duration_ms = round(len(samples) / sample_rate * 1000)
    speech_ratio = sum(1 for active in expanded if active) / max(1, len(expanded))
    clipping_ratio = sum(1 for sample in samples if abs(sample) >= 32700) / max(1, len(samples))
    overall_rms = math.sqrt(sum(sample * sample for sample in samples) / max(1, len(samples)))
    rms_db = 20 * math.log10(max(1, overall_rms) / 32768)
    return {
        "durationMs": duration_ms,
        "speechRatio": round(speech_ratio, 4),
        "pauseCount": pause_count,
        "clippingRatio": round(clipping_ratio, 6),
        "rmsDb": round(rms_db, 2),
    }


def read_wav(payload):
    if len(payload) < 44 or payload[:4] != b"RIFF" or payload[8:12] != b"WAVE":
        raise ValueError("录音不是有效的 WAV 文件")
    offset = 12
    audio_format = channels = sample_rate = bits_per_sample = None
    pcm = None
    while offset + 8 <= len(payload):
        chunk_id = payload[offset:offset + 4]
        chunk_size = struct.unpack_from("<I", payload, offset + 4)[0]
        chunk_start = offset + 8
        chunk_end = chunk_start + chunk_size
        if chunk_end > len(payload):
            raise ValueError("WAV 文件数据不完整")
        if chunk_id == b"fmt " and chunk_size >= 16:
            audio_format, channels, sample_rate, _, _, bits_per_sample = struct.unpack_from("<HHIIHH", payload, chunk_start)
            if audio_format == 0xFFFE and chunk_size >= 40:
                audio_format = struct.unpack_from("<H", payload, chunk_start + 24)[0]
        elif chunk_id == b"data":
            pcm = payload[chunk_start:chunk_end]
        offset = chunk_end + (chunk_size % 2)
    if audio_format != 1 or channels != 1 or sample_rate != 16000 or bits_per_sample != 16 or pcm is None:
        raise ValueError("录音必须是 16kHz、16bit、单声道 PCM WAV")
    return pcm, sample_rate


def transcribe_wav(payload):
    pcm, sample_rate = read_wav(payload)

    samples = array("h")
    samples.frombytes(pcm)
    if sys.byteorder != "little":
        samples.byteswap()

    recognizer = KaldiRecognizer(MODEL, sample_rate)
    recognizer.SetWords(True)
    segments = []
    for offset in range(0, len(pcm), 8000):
        if recognizer.AcceptWaveform(pcm[offset:offset + 8000]):
            segments.append(json.loads(recognizer.Result()))
    segments.append(json.loads(recognizer.FinalResult()))

    words = []
    for segment in segments:
        for item in segment.get("result", []):
            words.append({
                "word": item.get("word", ""),
                "confidence": round(float(item.get("conf", 0)), 4),
                "start": round(float(item.get("start", 0)), 3),
                "end": round(float(item.get("end", 0)), 3),
            })
    transcript = " ".join(item["word"] for item in words).strip()
    return {
        "transcript": transcript,
        "words": words,
        "audioMetrics": analyze_audio(samples, sample_rate),
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "KaikouSpeechWorker/1"

    def send_json(self, status_code, data):
        payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"status": "ok", "model": "vosk-small-en-us-0.15"})
            return
        self.send_json(404, {"message": "not found"})

    def do_POST(self):
        if self.path != "/transcribe":
            self.send_json(404, {"message": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 44 or length > MAX_AUDIO_BYTES:
                self.send_json(400, {"message": "录音文件为空或过大"})
                return
            if not TRANSCRIPTION_SLOTS.acquire(blocking=False):
                self.send_json(429, {"message": "评分人数较多，请稍后重试"})
                return
            try:
                result = transcribe_wav(self.rfile.read(length))
                self.send_json(200, result)
            finally:
                TRANSCRIPTION_SLOTS.release()
        except ValueError as error:
            self.send_json(400, {"message": str(error)})
        except Exception as error:
            print(f"transcription failed: {error}", file=sys.stderr, flush=True)
            self.send_json(500, {"message": "本地语音识别失败"})

    def log_message(self, message_format, *args):
        print(f"{self.address_string()} {message_format % args}", flush=True)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"speech worker listening on :{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
