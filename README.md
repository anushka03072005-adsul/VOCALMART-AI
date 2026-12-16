# VocaMart AI

An accessible, voice-enabled online store. Customers can shop with a keyboard, a screen reader, or their voice; admins get AI help with product data.

| Layer | Technologies |
|---|---|
| Frontend | Next.js 16, TypeScript, Tailwind CSS 4, shadcn/ui |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2, Alembic |
| Database | PostgreSQL 16 with pgvector |
| Voice | Whisper (speech-to-text), librosa (audio), custom PyTorch intent classifier |
| AI | MiniLM embeddings (semantic search), CLIP + OpenCV (attribute prediction), Flan-T5 (descriptions) |
| Jobs | Celery + Redis |
| Services | Cloudinary (images), Razorpay (payments) |
| Deployment | Docker; free hosting on Render (web + API) and Neon (Postgres) |

## Architecture

```
Browser ──► Next.js (apps/web) ──/api proxy──► FastAPI (backend) ──► PostgreSQL + pgvector
              server-renders catalog              │                    Redis ◄── Celery worker / beat
                                                  ├── Whisper, intent model, MiniLM, CLIP, Flan-T5
                                                  └── Razorpay, Cloudinary
```

The browser only ever talks to the Next.js origin. `/api/*` is rewritten to the backend, so the httpOnly session cookie is first-party and no cross-site cookie setup is needed.

## Getting started

Prerequisites: Docker, Python 3.12, Node.js 22.

```bash
# 1. Infrastructure (Postgres with pgvector, Redis)
docker compose up -d

# 2. Backend
cd backend
python -m venv .venv
.venv\Scripts\activate                     # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements-ml.txt         # optional: voice + AI features
copy .env.example .env                     # macOS/Linux: cp .env.example .env
alembic upgrade head
python -m app.db.seed.catalog
python -m app.db.seed.products
python -m app.cli create-admin --email you@example.com --name "Your Name"
python -m app.ml.intent.train              # ~1 minute; also trained automatically on first use
python -m app.cli index-embeddings         # semantic search vectors
uvicorn app.main:app --reload --port 8001  # http://localhost:8001/docs

# 3. Background worker (another terminal, in backend/)
celery -A app.worker worker --loglevel=info --pool=solo   # --pool=solo is for Windows
celery -A app.worker beat --loglevel=info

# 4. Frontend (another terminal)
cd apps/web
npm install
npm run dev                                # http://localhost:3000
```

The first voice command and the first AI request download their models from Hugging Face (Whisper base about 290 MB, CLIP about 600 MB, Flan-T5 base about 1 GB). Set `PRELOAD_MODELS=true` to load the voice models at startup instead.

### Full stack in Docker

```bash
docker compose --profile app up -d --build
```

This runs Postgres, Redis, the API, a Celery worker and beat scheduler, and the web app. Migrations run automatically when the API container starts.

## Configuration

Backend settings come from environment variables or `backend/.env`. See [`backend/.env.example`](backend/.env.example) for the full list. The important ones:

| Variable | Purpose |
|---|---|
| `DATABASE_URL`, `REDIS_URL` | Connections |
| `ENVIRONMENT` | `production` turns on JSON logs, hides `/docs`, and refuses to start with unsafe settings |
| `SESSION_COOKIE_SECURE` | Must be `true` in production (HTTPS-only cookie) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Payments (test-mode keys work) |
| `CLOUDINARY_*` | Admin image uploads |
| `WHISPER_MODEL` | `openai/whisper-tiny` is about 3× faster than the default `whisper-base` on CPU |
| `SENTRY_DSN` | Error reporting (optional) |

Without Razorpay or Cloudinary keys, those endpoints return a clear `503` and the rest of the app works.

## Features

### Shopping
- Category tree, keyword search, price and attribute filters with live counts, sorting, pagination
- Cart with stock checks; free shipping over ₹999
- Pay online with Razorpay, or cash on delivery
- Checkout reserves stock with row locks; unpaid orders are cancelled after 30 minutes and their stock released
- Order history; addresses are copied onto each order so history never changes

### Payments (Razorpay)
1. `POST /api/payments/razorpay/order` creates a Razorpay order (or reuses an open one).
2. Razorpay Checkout runs in the browser.
3. `POST /api/payments/razorpay/verify` checks the HMAC signature before marking the order paid.
4. `POST /api/payments/razorpay/webhook` handles `payment.captured`, `payment.failed` and `order.paid`. It verifies the signature and ignores repeated event ids. Point your Razorpay webhook at `https://<api-host>/api/payments/razorpay/webhook`.

A payment that arrives after its order expired is recorded and flagged **Refund required** in the admin dashboard.

### Accessibility
- Skip link, landmarks, heading structure, labelled form controls, focusable error summaries
- Status changes are announced through ARIA live regions, with optional spoken feedback
- A plain-language spoken summary for every product, with a Listen button
- Filters apply only when submitted, and the filter form works without JavaScript
- Large-text and high-contrast modes, strong focus rings, 40–44 px targets, reduced-motion support
- Keyboard shortcuts: `/` search, `Alt+C` cart, `Alt+V` start or pause voice, `?` help
- Atkinson Hyperlegible typeface (designed by the Braille Institute for low-vision readers), thick outlines on every control

### Voice shopping (hands-free)
When VocaMart opens it asks for a single key press or tap (browsers don't let a page speak before one). After that the assistant keeps listening and holds a conversation, so a blind shopper can go from search to a placed order without touching anything:

- **Search:** "show me shoes under 3000". Results are read as a numbered list that matches the numbers on screen.
- **Follow-ups:** "number two", "next", "previous", "describe it", "how much is it", "add it to my cart", "add number three to my cart".
- **Checkout by voice:** "checkout" reads the cart, asks for a delivery address field by field if there isn't one (PIN and phone are spoken digit by digit and read back), asks how to pay, and confirms before placing the order. Cash on delivery completes entirely by voice.
- **Any time:** "stop" interrupts speech, "repeat", "help", "where am I", "go back", "my orders", and "stop listening" / "Hey VocaMart" to pause and wake it.

Replies are spoken with the browser's speech synthesis, or sent to the user's screen reader instead (a setting on the Accessibility page).

How listening works:

1. **Browser recognition** (Chrome, Edge, Safari): the Web Speech API in continuous mode. Fast, and no load on the server; Chrome and Edge send the audio to their makers' speech services.
2. **Whisper fallback** (other browsers, or by choice): the page detects when you start and stop talking, converts the recording to 16 kHz mono WAV, and posts it to `/api/voice/transcribe`. librosa resamples, trims and normalises it, and Whisper transcribes it.

The conversation itself (results, numbers, checkout and address dialogs) runs in the browser (`components/voice/assistant.tsx`). Open-ended commands go to `/api/voice/text`, where a fastText-style PyTorch model (hashed word and character n-grams → `EmbeddingBag` → MLP) classifies one of 9 intents. It trains in about a minute on generated commands; on 20 handwritten phrases it never saw it gets 100% right, which is a sanity check rather than a benchmark. Category, brand, colour, price range and quantity are extracted against the live catalog.

### AI for admins
- **Semantic search:** product text is embedded with MiniLM into pgvector (HNSW, cosine). A keyword search with no matches falls back to similar products, and "Search by meaning" ranks results by similarity.
- **Attribute suggestions from a photo:** OpenCV finds the dominant colour (k-means in LAB space, ignoring white backgrounds) and flags small, blurry or dark images. CLIP zero-shot classification suggests other visual attributes from the category's allowed values.
- **Description drafts:** Flan-T5 writes from the product's attributes. Small models can invent details, so drafts are labelled for review and never published automatically.

## Testing

```bash
cd backend && pytest                          # uses a separate vocamart_test database
cd apps/web && npm run lint && npx tsc --noEmit
```

Backend tests run against real PostgreSQL. Each test runs in a transaction that is rolled back afterwards. ML models are replaced with small fakes, except the intent classifier, which is trained and evaluated for real.

CI (`.github/workflows/ci.yml`) runs the backend tests and `alembic check` (which fails if models and migrations drift apart), frontend lint, type-check and build, and Docker image builds.

## Deployment

**Free hosting (Render + Neon):** follow [docs/deploy-free.md](docs/deploy-free.md). [`render.yaml`](render.yaml) runs the website and the API on Render's free plan (Singapore); the database is a free Neon Postgres with `vector`. The free API image ([`backend/Dockerfile.free`](backend/Dockerfile.free)) leaves out PyTorch: voice works through the browser's speech recognition, and the API itself expires unpaid orders instead of a Celery worker. A GitHub Actions job keeps both services awake during the day.

**Bigger servers:** `backend/Dockerfile` includes the full AI stack (Whisper, image analysis, semantic search) and needs at least 2 GB of RAM, plus Redis and a Celery worker (`celery -A app.worker worker -B`). The website's `/api` rewrite proxies to `BACKEND_URL`, so cookies stay first-party.

## Monitoring

- `GET /health`: liveness
- `GET /health/ready`: checks the database (required) and Redis (reported only)
- Every response carries an `X-Request-ID`, and each request is logged once with method, path, status and duration (JSON in production)
- Set `SENTRY_DSN` to report errors to Sentry

## Project layout

```
backend/
  app/api/routes/   HTTP endpoints        app/services/   business logic
  app/models/       SQLAlchemy models     app/ml/         voice + AI models
  app/core/         config, security, rate limiting, logging
  app/tasks.py      Celery jobs           alembic/        migrations
apps/web/
  app/              routes (App Router)   components/     UI, providers, a11y, voice
  lib/              API client, types, formatting, audio encoding
```
