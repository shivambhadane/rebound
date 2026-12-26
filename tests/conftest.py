import pytest

import limits


@pytest.fixture(autouse=True)
def fresh_limits(monkeypatch):
    """Tests never reach a real counter, and start from nothing."""
    monkeypatch.setattr(limits, "_memory", {})
    for name in ("GOOGLE_CLIENT_ID", "JUDGE_CODE", "VERCEL", "REBOUND_PUBLIC", "REBOUND_PAID", "REBOUND_DAY_RUPEES",
                 "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"):
        monkeypatch.delenv(name, raising=False)
