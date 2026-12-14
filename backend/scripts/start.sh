#!/bin/sh
# Apply migrations, then serve.
# WEB_CONCURRENCY > 1 runs several worker processes; each loads its own copy of
# the ML models, so keep it at 1 on small machines when voice/AI is enabled.
set -e
alembic upgrade head
# First deploy on an empty database: load the store catalog.
if [ "${SEED_STORE:-false}" = "true" ]; then
  python -m app.db.seed.store --if-empty
fi

WORKERS="${WEB_CONCURRENCY:-1}"
EXTRA=""
if [ "$WORKERS" -gt 1 ]; then
  # Importing the app can take a while on cold starts; don't kill slow workers.
  EXTRA="--workers $WORKERS --timeout-worker-healthcheck 60"
fi

exec uvicorn app.main:app \
  --host 0.0.0.0 \
  --port "${PORT:-8000}" \
  --proxy-headers \
  --forwarded-allow-ips="*" \
  $EXTRA
