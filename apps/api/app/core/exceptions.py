from typing import Any


class DevOrbitException(Exception):
    """Base operational exception for DevOrbit API services.

    Operational exceptions (is_operational=True) are expected errors whose safe messages
    may be returned directly to API callers.
    Non-operational exceptions (is_operational=False) represent unexpected system/database
    failures whose messages and stack traces must NEVER leak to client-facing HTTP responses.
    """

    def __init__(
        self,
        status_code: int = 500,
        code: str = "INTERNAL_SERVER_ERROR",
        message: str = "Internal Server Error",
        details: Any = None,
        is_operational: bool = True,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details
        self.is_operational = is_operational


class BadRequestException(DevOrbitException):
    def __init__(self, message: str = "Bad Request", details: Any = None) -> None:
        super().__init__(
            status_code=400,
            code="BAD_REQUEST",
            message=message,
            details=details,
            is_operational=True,
        )


class UnauthorizedException(DevOrbitException):
    def __init__(
        self, message: str = "Unauthorized: Authentication required", details: Any = None
    ) -> None:
        super().__init__(
            status_code=401,
            code="UNAUTHORIZED",
            message=message,
            details=details,
            is_operational=True,
        )


class ForbiddenException(DevOrbitException):
    def __init__(
        self, message: str = "Forbidden: Insufficient permissions", details: Any = None
    ) -> None:
        super().__init__(
            status_code=403,
            code="FORBIDDEN",
            message=message,
            details=details,
            is_operational=True,
        )


class NotFoundException(DevOrbitException):
    def __init__(self, message: str = "Resource not found", details: Any = None) -> None:
        super().__init__(
            status_code=404,
            code="NOT_FOUND",
            message=message,
            details=details,
            is_operational=True,
        )


class MethodNotAllowedException(DevOrbitException):
    def __init__(self, message: str = "Method Not Allowed", details: Any = None) -> None:
        super().__init__(
            status_code=405,
            code="METHOD_NOT_ALLOWED",
            message=message,
            details=details,
            is_operational=True,
        )


class ConflictException(DevOrbitException):
    def __init__(self, message: str = "Conflict", details: Any = None) -> None:
        super().__init__(
            status_code=409,
            code="CONFLICT",
            message=message,
            details=details,
            is_operational=True,
        )


class ValidationException(DevOrbitException):
    def __init__(self, message: str = "Validation failed", details: Any = None) -> None:
        super().__init__(
            status_code=422,
            code="VALIDATION_ERROR",
            message=message,
            details=details,
            is_operational=True,
        )


class RateLimitException(DevOrbitException):
    def __init__(
        self, message: str = "Too many requests. Please try again later.", details: Any = None
    ) -> None:
        super().__init__(
            status_code=429,
            code="RATE_LIMITED",
            message=message,
            details=details,
            is_operational=True,
        )


class InternalServerException(DevOrbitException):
    def __init__(self, message: str = "Internal Server Error", details: Any = None) -> None:
        super().__init__(
            status_code=500,
            code="INTERNAL_SERVER_ERROR",
            message=message,
            details=details,
            is_operational=False,
        )


class DatabaseConnectionError(DevOrbitException):
    """Exception raised when database connection fails.
    Non-operational: ensures connection strings, passwords, and hosts are NEVER leaked.
    """

    def __init__(self, message: str = "Database connection failed", details: Any = None) -> None:
        super().__init__(
            status_code=500,
            code="DATABASE_ERROR",
            message=message,
            details=details,
            is_operational=False,
        )
