"""Vercel entry point for Vaultchart (scripts/charts).

vercel.json rewrites every /api/* request to this file, and Vercel's Python runtime calls the class named
`handler`, which is the same request handler the local server uses. The built React app is served by
Vercel as static files, and middleware.js puts a password in front of both.
"""
import os
import sys
from pathlib import Path

os.environ.setdefault("VAULTCHART_DATA", "/tmp")      # the only writable folder on Vercel; holds the copy of the Sheet
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from http.server import BaseHTTPRequestHandler  # noqa: E402

from scripts.charts.__main__ import Handler  # noqa: E402


class handler(Handler, BaseHTTPRequestHandler):
    """Vaultchart's handler under the name Vercel looks for. Vercel only treats a file as a Python
    function when it defines this class itself, so an import alias is not enough."""
