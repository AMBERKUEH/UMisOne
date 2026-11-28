import pytest
from fastapi import HTTPException

from app.db import db
from app.quota import reserve_gateway_call


def test_shared_gateway_quota(client):
    reserve_gateway_call(100, 250)
    with pytest.raises(HTTPException) as error:
        reserve_gateway_call(100, 250)
    assert error.value.status_code == 429
    with db() as conn:
        assert conn.execute("SELECT count(*) FROM gateway_usage").fetchone()[0] == 1


def test_budget_before_provider(client):
    with pytest.raises(HTTPException) as error:
        reserve_gateway_call(1_000_000, 750)
    assert error.value.status_code == 429
    with db() as conn:
        assert conn.execute("SELECT count(*) FROM gateway_usage").fetchone()[0] == 0
