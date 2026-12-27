"""Every error response has the same shape: code, message, fields.

Clients translate `code`; `message` is for developers.
"""

from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException


class ErrorResponse(BaseModel):
    code: str
    message: str
    fields: dict[str, str] | None = None


class ApiError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        *,
        fields: dict[str, str] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.body = ErrorResponse(code=code, message=message, fields=fields)
        self.headers = headers


def not_found() -> ApiError:
    return ApiError(404, "not_found", "Not found")


def forbidden() -> ApiError:
    return ApiError(403, "forbidden", "You are not allowed to do this")


def not_authenticated() -> ApiError:
    return ApiError(401, "not_authenticated", "Log in first")


def _response(
    status: int, body: ErrorResponse, headers: dict[str, str] | None = None
) -> JSONResponse:
    return JSONResponse(body.model_dump(), status_code=status, headers=headers)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return _response(exc.status, exc.body, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Only the error type is returned: the input itself may be a password.
        fields = {
            ".".join(str(part) for part in error["loc"][1:]) or "body": error["type"]
            for error in exc.errors()
        }
        return _response(
            422, ErrorResponse(code="validation_error", message="Invalid input", fields=fields)
        )

    @app.exception_handler(HTTPException)
    async def _http(_: Request, exc: HTTPException) -> JSONResponse:
        phrase = HTTPStatus(exc.status_code).phrase
        code = phrase.lower().replace(" ", "_")
        message = "Not found" if exc.status_code == 404 else phrase
        headers = dict(exc.headers) if exc.headers else None
        return _response(exc.status_code, ErrorResponse(code=code, message=message), headers)

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, __: Exception) -> JSONResponse:
        # Starlette logs the traceback.
        return _response(500, ErrorResponse(code="internal_error", message="Something went wrong"))
