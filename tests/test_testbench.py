import json
import os
import subprocess
import sys

import pytest

import app as rebound

BOOK = "00000000-0000-4000-8000-000000000000"


@pytest.fixture
def client(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    import testbench

    monkeypatch.setattr(rebound, "DATA", tmp_path)
    rebound.save_book({"id": BOOK, "title": "t", "language": "en-IN", "type": "png", "page_count": 1,
                       "pages_done": 1, "status": "ready", "pages": []})
    raw = [{"number": 1, "blocks": [{"text": "12", "layout_tag": "page-number"}, {"text": "It ran.\nIt hid."}]}]
    rebound.write_file(tmp_path / BOOK / "raw.json", json.dumps(raw).encode())
    bench = FastAPI()
    bench.include_router(testbench.router)
    return TestClient(bench)


def test_cleaning_again_and_seeing_what_was_removed(client):
    assert client.get("/test/status").json()["books"][0]["id"] == BOOK
    assert client.post(f"/test/books/{BOOK}/clean").json() == {"pages": 1}
    blocks = client.get(f"/test/books/{BOOK}/raw").json()[0]["blocks"]
    assert [b["kept"] for b in blocks] == [False, True]


@pytest.mark.parametrize("setting, present", [("0", "False"), ("1", "True")])
def test_page_exists_only_in_test_mode(setting, present):
    code = "import app; print('testbench' in __import__('sys').modules)"
    out = subprocess.run([sys.executable, "-c", code], env={**os.environ, "REBOUND_TEST": setting},
                         cwd=rebound.ROOT, capture_output=True, text=True)
    assert out.stdout.strip() == present, out.stderr
