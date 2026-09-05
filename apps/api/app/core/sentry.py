import logging
from typing import Any

import sentry_sdk
from sentry_sdk.types import Event, Hint
from temporalio import activity
from temporalio.worker import ActivityInboundInterceptor, ExecuteActivityInput, Interceptor

from app.core.config import settings

logger = logging.getLogger("devorbyx.sentry")

FILTERED_VALUE = "[FILTERED]"

SENSITIVE_KEY_SUBSTRINGS = (
    "password",
    "secret",
    "token",
    "api_key",
    "apikey",
    "auth",
    "credential",
    "private_key",
    "session",
    "cookie",
    "jwt",
    "bearer",
    "cvv",
    "card_number",
    "credit_card",
)

SENSITIVE_HEADERS = {
    "authorization",
    "cookie",
    "set-cookie",
    "proxy-authorization",
    "x-auth-token",
    "x-api-key",
    "x-internal-secret",
    "x-csrf-token",
    "x-xsrf-token",
}


def is_sensitive_key(key: str) -> bool:
    """Checks if a header or field name represents sensitive PII or credentials."""
    lowered = str(key).lower()
    if lowered in SENSITIVE_HEADERS:
        return True
    return any(sub in lowered for sub in SENSITIVE_KEY_SUBSTRINGS)


def scrub_dict_or_data(data: Any, seen: set[int] | None = None) -> Any:
    """Recursively traverses dictionaries, lists, and collections to redact sensitive keys."""
    if data is None or isinstance(data, (int, float, bool)):
        return data

    if seen is None:
        seen = set()

    obj_id = id(data)
    if obj_id in seen:
        return "[CIRCULAR]"

    if isinstance(data, dict):
        seen.add(obj_id)
        result: dict[str, Any] = {}
        for k, v in data.items():
            str_key = str(k)
            if is_sensitive_key(str_key):
                result[str_key] = FILTERED_VALUE
            else:
                result[str_key] = scrub_dict_or_data(v, seen)
        return result

    if isinstance(data, (list, tuple, set)):
        seen.add(obj_id)
        scrubbed_list = [scrub_dict_or_data(item, seen) for item in data]
        return type(data)(scrubbed_list)

    return data


def scrub_sentry_event_python(event: Event, hint: Hint | None = None) -> Event | None:
    """PII & Secret Scrubbing beforeSend hook for Python Sentry SDK.

    Replaces sensitive headers (Authorization, Cookie, X-Api-Key) and variables
    containing password, token, or secret with [FILTERED] before leaving the server.
    """
    if not event:
        return event

    # 1. Scrub Request Headers and Cookies
    request = event.get("request")
    if isinstance(request, dict):
        headers = request.get("headers")
        if isinstance(headers, dict):
            scrubbed_headers: dict[str, Any] = {}
            for k, v in headers.items():
                if is_sensitive_key(str(k)):
                    scrubbed_headers[k] = FILTERED_VALUE
                else:
                    scrubbed_headers[k] = v
            request["headers"] = scrubbed_headers

        cookies = request.get("cookies")
        if isinstance(cookies, str):
            request["cookies"] = FILTERED_VALUE
        elif isinstance(cookies, dict):
            request["cookies"] = {k: FILTERED_VALUE for k in cookies}

        data = request.get("data")
        if data is not None:
            request["data"] = scrub_dict_or_data(data)

        query_string = request.get("query_string")
        if isinstance(query_string, dict):
            request["query_string"] = scrub_dict_or_data(query_string)

    # 2. Scrub Extra data
    extra = event.get("extra")
    if isinstance(extra, dict):
        event["extra"] = scrub_dict_or_data(extra)

    # 3. Scrub Contexts
    contexts = event.get("contexts")
    if isinstance(contexts, dict):
        for ctx_name, ctx_val in contexts.items():
            if isinstance(ctx_val, dict):
                contexts[ctx_name] = scrub_dict_or_data(ctx_val)

    # 4. Scrub Breadcrumbs
    breadcrumbs = event.get("breadcrumbs")
    if isinstance(breadcrumbs, dict):
        bc_values = breadcrumbs.get("values")
        if isinstance(bc_values, list):
            for bc in bc_values:
                if isinstance(bc, dict) and "data" in bc:
                    bc["data"] = scrub_dict_or_data(bc["data"])
    elif isinstance(breadcrumbs, list):
        for bc in breadcrumbs:
            if isinstance(bc, dict) and "data" in bc:
                bc["data"] = scrub_dict_or_data(bc["data"])

    # 5. Scrub User
    user = event.get("user")
    if isinstance(user, dict):
        event["user"] = scrub_dict_or_data(user)

    return event


def init_sentry() -> bool:
    """Initializes Sentry SDK with PII scrubbing and environment configuration.

    Only initializes if SENTRY_DSN or NEXT_PUBLIC_SENTRY_DSN is configured,
    preventing crashes in local development when no DSN is provided.
    """
    dsn = getattr(settings, "SENTRY_DSN", None) or getattr(settings, "NEXT_PUBLIC_SENTRY_DSN", None)
    if not dsn:
        logger.info("SENTRY_DSN not configured; Sentry monitoring is disabled.")
        return False

    env = getattr(settings, "SENTRY_ENVIRONMENT", None) or getattr(
        settings, "ENVIRONMENT", "development"
    )
    traces_sample_rate = getattr(settings, "SENTRY_TRACES_SAMPLE_RATE", 1.0)

    sentry_sdk.init(
        dsn=dsn,
        environment=env,
        traces_sample_rate=traces_sample_rate,
        before_send=scrub_sentry_event_python,
        send_default_pii=False,
    )
    logger.info("Sentry initialized successfully for environment: %s", env)
    return True


class SentryActivityInboundInterceptor(ActivityInboundInterceptor):
    """Activity interceptor that catches exceptions and reports them to Sentry
    with Temporal execution metadata and correlation IDs (run_id, user_id).
    """

    async def execute_activity(self, input: ExecuteActivityInput) -> Any:
        try:
            return await super().execute_activity(input)
        except Exception as exc:
            run_id: str | None = None
            user_id: str | None = None
            activity_type = "unknown"
            workflow_id = "unknown"

            if activity.in_activity():
                info = activity.info()
                activity_type = info.activity_type
                workflow_id = info.workflow_id
                if info.workflow_id.startswith("run-"):
                    run_id = info.workflow_id[4:]

            # Check input arguments for run_id, user_id, triggered_by_user_id
            for arg in input.args or []:
                if hasattr(arg, "run_id") and arg.run_id:
                    run_id = str(arg.run_id)
                elif isinstance(arg, dict) and arg.get("run_id"):
                    run_id = str(arg["run_id"])
                if hasattr(arg, "user_id") and arg.user_id:
                    user_id = str(arg.user_id)
                elif hasattr(arg, "triggered_by_user_id") and arg.triggered_by_user_id:
                    user_id = str(arg.triggered_by_user_id)
                elif isinstance(arg, dict):
                    user_id = (
                        str(arg.get("user_id") or arg.get("triggered_by_user_id") or "") or user_id
                    )

            logger.error(
                "Temporal activity '%s' failed [workflow_id=%s, run_id=%s, user_id=%s]: %s",
                activity_type,
                workflow_id,
                run_id or "none",
                user_id or "none",
                exc,
                exc_info=True,
            )

            if sentry_sdk.is_initialized():
                with sentry_sdk.isolation_scope() as scope:
                    if activity.in_activity():
                        info = activity.info()
                        scope.set_tag("temporal.activity_type", info.activity_type)
                        scope.set_tag("temporal.activity_id", info.activity_id)
                        scope.set_tag("temporal.workflow_id", info.workflow_id)
                        scope.set_tag("temporal.workflow_type", info.workflow_type)
                        scope.set_tag("temporal.task_queue", info.task_queue)
                        scope.set_tag("temporal.attempt", str(info.attempt))
                    if run_id:
                        scope.set_tag("run_id", run_id)
                    if user_id:
                        scope.set_tag("user_id", user_id)
                        scope.set_user({"id": user_id})
                    sentry_sdk.capture_exception(exc)
            raise


class SentryInterceptor(Interceptor):
    """Temporal worker interceptor providing Sentry error tracking for activities."""

    def intercept_activity(self, next: ActivityInboundInterceptor) -> ActivityInboundInterceptor:
        return SentryActivityInboundInterceptor(super().intercept_activity(next))
