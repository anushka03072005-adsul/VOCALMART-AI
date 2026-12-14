from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Vocamart AI API"
    environment: str = "development"

    database_url: str = (
        "postgresql+psycopg://vocamart:vocamart_dev_password"
        "@127.0.0.1:5432/vocamart"
    )
    redis_url: str = "redis://127.0.0.1:6379/0"

    # Background jobs: set false to skip queueing (e.g. tests, or no worker running).
    enqueue_tasks: bool = True
    # Without a separate worker (free hosting), the API itself cancels unpaid
    # orders past their payment window, every few minutes.
    expire_orders_in_app: bool = False

    # Rate limiting (requests per window, per client IP)
    rate_limit_enabled: bool = True
    auth_rate_limit: int = 10  # login/register attempts per minute
    voice_rate_limit: int = 30  # voice commands per minute

    # Monitoring
    log_level: str = "INFO"
    sentry_dsn: str | None = None

    # Comma-separated list of allowed browser origins.
    cors_origins: str = "http://localhost:3000"

    # Commerce
    free_shipping_threshold: int = 999
    shipping_fee: int = 49
    currency: str = "INR"
    # Unpaid orders are cancelled (and stock released) after this many minutes.
    pending_order_ttl_minutes: int = 30

    # Auth
    session_ttl_days: int = 7
    session_cookie_name: str = "vocamart_session"
    session_cookie_secure: bool = False

    # Cloudinary (image storage)
    cloudinary_cloud_name: str | None = None
    cloudinary_api_key: str | None = None
    cloudinary_api_secret: str | None = None

    # Razorpay (payments, use test-mode keys in development)
    razorpay_key_id: str | None = None
    razorpay_key_secret: str | None = None
    razorpay_webhook_secret: str | None = None
    # Razorpay's largest single payment (5 lakh unless the account has a higher
    # limit). Bigger orders are paid in parts of at most this much.
    razorpay_max_payment: int = 500_000

    # AI / ML
    whisper_model: str = "openai/whisper-base"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    embedding_dimensions: int = 384
    vision_model: str = "openai/clip-vit-base-patch32"
    description_model: str = "google/flan-t5-base"
    intent_model_path: str = "ml_artifacts/intent_classifier.pt"
    # Load Whisper and the intent model at startup instead of on the first voice request.
    preload_models: bool = False
    # Load the semantic-search language model (~700 MB with PyTorch) the first
    # time a voice search finds nothing. Off by default: on small machines it
    # pushes everything else into swap and slows the whole site down.
    semantic_autoload: bool = False

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("database_url")
    @classmethod
    def _psycopg_driver(cls, url: str) -> str:
        """Accept the plain postgres:// URLs hosts like Neon give out."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"

    def production_problems(self) -> list[str]:
        """Settings that are unsafe outside development."""
        problems = []
        if not self.session_cookie_secure:
            problems.append("SESSION_COOKIE_SECURE must be true (HTTPS only cookies)")
        if "vocamart_dev_password" in self.database_url:
            problems.append("DATABASE_URL uses the development password")
        if any(o.startswith("http://") and "localhost" not in o for o in self.cors_origin_list):
            problems.append("CORS_ORIGINS should use https")
        return problems

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
