from app.contracts import ErrorCode, ErrorDetail, ErrorResponse

MESSAGES = {
    ErrorCode.INVALID_REQUEST: "The request is invalid.",
    ErrorCode.ENGINE_NOT_FOUND: "The selected engine does not exist.",
    ErrorCode.MODEL_NOT_READY: "The selected engine is not available.",
    ErrorCode.UPSTREAM_TIMEOUT: "The selected engine exceeded its time limit.",
    ErrorCode.UPSTREAM_FAILURE: "The selected engine could not complete the analysis.",
    ErrorCode.RATE_LIMITED: "The analysis capacity is busy. Try again later.",
    ErrorCode.REQUEST_TOO_LARGE: "The request body exceeds the allowed size.",
    ErrorCode.NOT_FOUND: "The requested resource does not exist.",
    ErrorCode.INTERNAL_ERROR: "The request could not be completed.",
    ErrorCode.ARTIFACT_INVALID: "The research artifact is unavailable or invalid.",
    ErrorCode.UPSTREAM_AUTH: "The analysis backend rejected this service's credentials.",
    ErrorCode.MODEL_UNAVAILABLE: "The selected model is not available right now.",
    ErrorCode.UNKNOWN_MODEL: "The selected model does not exist.",
    ErrorCode.DAILY_LIMIT_REACHED: "The daily analysis limit of the engine is reached.",
    ErrorCode.QUEUE_FULL: "The analysis queue is full. Try again later.",
}


class ServiceError(Exception):
    def __init__(
        self,
        code: ErrorCode,
        status: int,
        engine_id: str | None = None,
        message: str | None = None,
        retry_after_s: int | None = None,
    ):
        # `message` must be a fixed string chosen in code, never request or upstream text.
        self.status = status
        self.response = ErrorResponse(
            error=ErrorDetail(
                code=code, message=message or MESSAGES[code], retry_after_s=retry_after_s
            ),
            engine_id=engine_id,
        )
        super().__init__(code.value)
