FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HF_HOME=/app/.cache/huggingface

WORKDIR /app

# libsndfile is needed by soundfile; libgomp by PyTorch/OpenCV.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libsndfile1 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt requirements-ml.txt ./
RUN pip install -r requirements.txt

# Set INSTALL_ML=false for a slim image without voice/AI features.
ARG INSTALL_ML=true
RUN if [ "$INSTALL_ML" = "true" ]; then \
      pip install torch==2.15.0 --index-url https://download.pytorch.org/whl/cpu \
      && pip install -r requirements-ml.txt ; \
    fi

COPY . .

RUN useradd --create-home --uid 1000 app \
    && mkdir -p /app/ml_artifacts /app/.cache \
    && chown -R app:app /app
USER app

# Train the small intent model at build time so the first voice request is fast.
RUN if [ "$INSTALL_ML" = "true" ]; then python -m app.ml.intent.train; fi

EXPOSE 8000
CMD ["sh", "scripts/start.sh"]
