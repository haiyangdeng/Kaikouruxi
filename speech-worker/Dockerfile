FROM docker.m.daocloud.io/library/python:3.11-slim-bookworm

ARG VOSK_VERSION=0.3.45
ARG VOSK_MODEL_URL=https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip
ARG VOSK_MODEL_SHA256=30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    VOSK_MODEL_PATH=/models/vosk-model-small-en-us-0.15

RUN pip install --no-cache-dir "vosk==${VOSK_VERSION}" \
    && python -c "import hashlib, io, os, urllib.request, zipfile; data=urllib.request.urlopen('${VOSK_MODEL_URL}', timeout=180).read(); assert hashlib.sha256(data).hexdigest() == '${VOSK_MODEL_SHA256}', 'Vosk model checksum mismatch'; os.makedirs('/models', exist_ok=True); zipfile.ZipFile(io.BytesIO(data)).extractall('/models')"

RUN useradd --system --uid 10001 --home-dir /nonexistent --shell /usr/sbin/nologin speech

WORKDIR /worker
COPY --chown=speech:speech worker.py ./worker.py
COPY --chown=speech:speech NOTICE.md ./NOTICE.md

USER speech
EXPOSE 8081

CMD ["python", "worker.py"]
