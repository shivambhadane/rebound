"""A rough page for testing the backend. Served only when REBOUND_TEST=1."""

from fastapi import APIRouter
from fastapi.responses import FileResponse

import app as rebound
import sarvam

router = APIRouter(prefix="/test")


@router.get("")
def page():
    return FileResponse(rebound.ROOT / "testbench.html", headers={"Cache-Control": "no-store"})


@router.get("/status")
def status():
    return {"key": sarvam.has_key(), "voices": sarvam.VOICES}
