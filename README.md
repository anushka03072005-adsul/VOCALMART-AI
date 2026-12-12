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
| Deployment | Docker, Vercel (web), Render (API) |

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
uvicorn app.main:app --reload              # http://localhost:8000/docs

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
- Keyboard shortcuts: `/` search, `Alt+C` cart, `Alt+V` voice, `?` help

### Voice commands
Press the microphone button (or `Alt+V`), speak, and press it again. Examples: “show me electronics under 30000”, “add two of these to my cart”, “what's in my cart”, “read the description”, “go to checkout”. A typed-command box gives the same features without a microphone.

How it works:

1. The browser records audio and converts it to 16 kHz mono WAV, so no ffmpeg is needed on the server.
2. librosa resamples it, trims silence and normalises the volume.
3. Whisper transcribes the speech.
4. A fastText-style PyTorch model (hashed word and character n-grams → `EmbeddingBag` → MLP) classifies one of 9 intents. It trains in about a minute on generated commands. Measured on 20 handwritten phrases it never saw, it gets 100% right. That test set is small, so treat the figure as a sanity check rather than a benchmark.
5. Category, brand, colour, price range and quantity are extracted against the live catalog, and the command is carried out.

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

**Backend on Render:** [`render.yaml`](render.yaml) defines the API, a Celery worker (with beat) and Redis. Use a Postgres that supports the `vector` extension; the migration enables it. Set the secrets in the Render dashboard. The ML models need a plan with at least 2 GB of RAM.

**Frontend on Vercel:** import `apps/web` and set `BACKEND_URL` to the Render API URL. The rewrite proxies `/api`, so cookies stay first-party.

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
