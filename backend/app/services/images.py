"""Product image storage on Cloudinary."""

from app.core.config import settings

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_BYTES = 5 * 1024 * 1024


class ImageStorageError(Exception):
    pass


class ImageStorageNotConfigured(ImageStorageError):
    pass


def is_configured() -> bool:
    return bool(
        settings.cloudinary_cloud_name
        and settings.cloudinary_api_key
        and settings.cloudinary_api_secret
    )


def _configure():
    if not is_configured():
        raise ImageStorageNotConfigured(
            "Image uploads need CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and "
            "CLOUDINARY_API_SECRET to be set"
        )
    import cloudinary

    cloudinary.config(
        cloud_name=settings.cloudinary_cloud_name,
        api_key=settings.cloudinary_api_key,
        api_secret=settings.cloudinary_api_secret,
        secure=True,
    )


def validate_image(content: bytes, content_type: str | None) -> None:
    if content_type not in ALLOWED_TYPES:
        raise ImageStorageError("Only JPEG, PNG and WebP images are allowed")
    if len(content) > MAX_BYTES:
        raise ImageStorageError("Images must be 5 MB or smaller")
    if not content:
        raise ImageStorageError("The uploaded file is empty")


def upload_image(content: bytes, folder: str = "vocamart/products") -> tuple[str, str]:
    """Upload bytes and return (secure_url, public_id)."""
    _configure()
    import cloudinary.uploader

    result = cloudinary.uploader.upload(content, folder=folder, resource_type="image")
    return result["secure_url"], result["public_id"]


def delete_image(public_id: str) -> None:
    if not is_configured():
        return
    _configure()
    import cloudinary.uploader

    cloudinary.uploader.destroy(public_id, resource_type="image")
