import os
import subprocess
import sys

import pytest

import app as rebound


@pytest.mark.parametrize("setting, present", [("0", "False"), ("1", "True")])
def test_page_exists_only_in_test_mode(setting, present):
    code = "import app; print('testbench' in __import__('sys').modules)"
    out = subprocess.run([sys.executable, "-c", code], env={**os.environ, "REBOUND_TEST": setting},
                         cwd=rebound.ROOT, capture_output=True, text=True)
    assert out.stdout.strip() == present, out.stderr
