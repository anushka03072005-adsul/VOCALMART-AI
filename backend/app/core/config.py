from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Vocamart AI API"
    environment: str = "development"

    database_url: str = (
        "postgresql+psycopg://vocamart:vocamart_dev_password"
        "@localhost:5432/vocamart"
    )
    redis_url: str = "redis://localhost:6379/0"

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

    # AI / ML
    whisper_model: str = "openai/whisper-base"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    embedding_dimensions: int = 384
    vision_model: str = "openai/clip-vit-base-patch32"
    description_model: str = "google/flan-t5-base"
    intent_model_path: str = "ml_artifacts/intent_classifier.pt"
    # Load Whisper and the intent model at startup instead of on the first voice request.
    preload_models: bool = False

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
