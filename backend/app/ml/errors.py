"""Exception types with no heavy imports, so API modules load without ML packages."""


class ImageError(ValueError):
    pass
