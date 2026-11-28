"""Guard the original visual document, including whitespace outside script elements."""
import hashlib
import re

from app.config import ROOT


ORIGINAL_NON_SCRIPT_SHA256 = "962e59e500085ba28083bc86129200749deb84943b38965db51aecb3e9bfa2d5"


def assert_original_markup(payload):
    outside_scripts = re.sub(rb"<script\b[^>]*>.*?</script\s*>", b"", payload, flags=re.I | re.S)
    assert len(outside_scripts) == 35336
    assert hashlib.sha256(outside_scripts).hexdigest() == ORIGINAL_NON_SCRIPT_SHA256


def test_original_markup_is_byte_identical():
    assert_original_markup((ROOT / "web" / "original.html").read_bytes())


def test_home_serves_the_original_document(client):
    response = client.get("/")
    response.raise_for_status()
    assert_original_markup(response.content)
