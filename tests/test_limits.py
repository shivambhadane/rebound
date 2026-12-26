import httpx
import pytest
from fastapi.testclient import TestClient

import access
import app as rebound
import limits
import sarvam


class Redis:
    """Enough of Upstash's web service to count."""

    def __init__(self):
        self.data, self.down = {}, False

    def post(self, url, headers, json, timeout):
        assert url == "https://counter.test/multi-exec" and headers == {"Authorization": "Bearer t"}
        if self.down:
            raise httpx.ConnectError("no")
        results = []
        for command, key, *rest in json:
            if command == "INCRBY":
                self.data[key] = self.data.get(key, 0) + rest[0]
            results.append({"result": self.data.get(key) if command != "EXPIRE" else 1})
        return httpx.Response(200, json=results, request=httpx.Request("POST", url))


@pytest.fixture
def redis(monkeypatch):
    redis = Redis()
    monkeypatch.setattr(limits.httpx, "post", redis.post)
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("KV_REST_API_URL", "https://counter.test")
    monkeypatch.setenv("KV_REST_API_TOKEN", "t")
    return redis


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "client")
    monkeypatch.setenv("JUDGE_CODE", "a-long-judge-code")
    monkeypatch.setattr(sarvam, "speak", lambda *_: b"mp3")
    return TestClient(rebound.app)


def say(client, letters=600, visitor="asha", kind="google"):
    cookie = access.ticket(access.Visitor(kind, visitor))
    return client.post("/api/speech", json={"text": "a" * letters, "language": "en-IN"},
                       headers={"cookie": f"{access.COOKIE}={cookie}"})


def test_a_visitor_stops_at_the_limit_and_others_go_on(client, redis):
    assert [say(client).status_code for _ in range(26)] == [200] * 25 + [429]
    assert "already heard still play" in say(client).json()["message"]
    assert say(client, visitor="ravi").status_code == 200
    assert not any("asha" in key for key in redis.data)


def test_everyone_stops_at_the_daily_total(client, redis, monkeypatch):
    monkeypatch.setenv("REBOUND_DAY_RUPEES", "5")
    assert [say(client, 500, f"reader{n}").status_code for n in range(4)] == [200, 200, 200, 429]
    # Some of the day's money is kept for judges.
    assert [say(client, 500, f"judge{n}", "judge").status_code for n in range(3)] == [200, 200, 429]


def test_a_judge_has_more(client, redis):
    assert [say(client, visitor="j", kind="judge").status_code for _ in range(76)] == [200] * 75 + [429]


@pytest.mark.parametrize("how", ["switch", "setting", "counter down", "no counter"])
def test_paid_calls_stop(client, redis, monkeypatch, how):
    monkeypatch.setattr(sarvam, "speak", lambda *_: pytest.fail("paid while off"))
    if how == "switch":
        redis.data["rebound:off"] = "1"
    elif how == "setting":
        monkeypatch.setenv("REBOUND_PAID", "off")
    elif how == "counter down":
        redis.down = True
    else:
        monkeypatch.delenv("KV_REST_API_URL")
    reply = say(client)
    assert reply.status_code == 429 and "sample story" in reply.json()["message"]


def test_a_failed_call_is_given_back(client, redis, monkeypatch):
    def fail(*_):
        raise sarvam.SarvamError("Please try again.")

    monkeypatch.setattr(sarvam, "speak", fail)
    assert say(client).status_code == 502
    assert set(redis.data.values()) == {0}


def test_a_laptop_has_only_the_daily_total(client, monkeypatch):
    assert all(say(client).status_code == 200 for _ in range(30))
    monkeypatch.setenv("REBOUND_DAY_RUPEES", "1")
    assert say(client).status_code == 429
