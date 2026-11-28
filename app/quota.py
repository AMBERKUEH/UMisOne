"""Reserve gateway budget across worker processes before a billable request."""
import math
import time

from fastapi import HTTPException

from .db import db


def reserve_gateway_call(input_bytes: int, output_tokens: int):
    now = time.time()
    # Count each input UTF-8 byte as a token for a conservative estimate and keep
    # headroom below the event's 1M TPM ceiling for the gateway's message overhead.
    budget = input_bytes + output_tokens
    with db(write=True) as conn:
        conn.execute("DELETE FROM gateway_usage WHERE sent_at <= ?", (now - 60,))
        usage = conn.execute("""SELECT count(*) AS requests, coalesce(sum(budget),0) AS total,
                                    max(sent_at) AS latest, min(sent_at) AS oldest FROM gateway_usage""").fetchone()
        wait = 0
        if usage["latest"] is not None:
            wait = max(0, usage["latest"] + 1.1 - now)
        if usage["requests"] >= 55 or usage["total"] + budget > 900_000:
            wait = max(wait, 60 + (usage["oldest"] or now) - now)
        if wait > 0:
            raise HTTPException(429, "Shared language gateway budget reached",
                                headers={"Retry-After": str(max(1, math.ceil(wait)))})
        conn.execute("INSERT INTO gateway_usage(sent_at,budget) VALUES(?,?)", (now, budget))
