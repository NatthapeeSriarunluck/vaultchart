"""The one door to everything outside this machine: web requests, the clock, keys, and where saved copies are kept.

Normally these do the ordinary thing. With VAULTCHART_FIXTURE set to a fixture folder (tests/charts/fixtures), every
answer comes from that folder instead, the clock stands still at the fixture's own date, .env.local is not read, and any
request that still tries to leave this machine is refused and written down in REFUSED. Tests and screenshots run this way.
"""
import os
import shutil
import socket
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

FOLDER = os.environ.get("VAULTCHART_FIXTURE")
REFUSED = []                    # addresses something tried to reach in fixture mode; the tests expect this to stay empty
fixture = None
if FOLDER:
    from .fixture import Fixture
    fixture = Fixture(Path(FOLDER))


def open_url(request, timeout, opener=None):
    """What urllib's urlopen returns for this request, or the fixture's saved answer to it."""
    if fixture:
        return fixture.open(request)
    return (opener.open if opener else urllib.request.urlopen)(request, timeout=timeout)


def now():
    """Seconds since 1970, as time.time()."""
    return fixture.now if fixture else time.time()


def data_folder(default):
    """Where the local copy of the Sheet is written: VAULTCHART_DATA or `default`. In fixture mode always a new temporary
    folder, so invented rows never land among real ones."""
    if fixture:
        for old in Path(tempfile.gettempdir()).glob("vaultchart-fixture-*"):     # left by earlier runs, which are stopped rather than closed
            try:
                if time.time() - old.stat().st_mtime > 7 * 86400:                # a week: longer than any run still going
                    shutil.rmtree(old, ignore_errors=True)
            except FileNotFoundError:                                            # another run starting now removed it first
                pass
        folder = Path(tempfile.mkdtemp(prefix="vaultchart-fixture-"))
        fixture.seed(folder)
        return folder
    return Path(os.environ.get("VAULTCHART_DATA") or default)


# The owner's own memos and valuation models. The copies in this repo are samples, so the hosted app reads the real ones from a private GitHub repo:
# PRIVATE_DATA_REPO ("owner/name") says which, PRIVATE_DATA_TOKEN is a token that can only read its contents.
PRIVATE = {"theses.json": "scripts/thesis/theses.json", "journal.json": "scripts/thesis/journal.json",
           "assumptions.json": "scripts/valuation/assumptions.json", "watchlist.json": "scripts/valuation/watchlist.json"}
KEPT = 600                      # seconds a private file is used before it is read again
_private, _private_lock = {}, threading.Lock()


def _read_private(name, folder):
    """The path of a fresh copy of one private file. A failed reading keeps the last good copy; without one it raises OSError."""
    with _private_lock:
        read, path = _private.get(name, (None, folder / name))
        if read is not None and now() - read < KEPT:
            return path
        request = urllib.request.Request(f"https://api.github.com/repos/{os.environ['PRIVATE_DATA_REPO']}/contents/{PRIVATE[name]}", headers={
            "Authorization": f"Bearer {os.environ.get('PRIVATE_DATA_TOKEN', '')}", "Accept": "application/vnd.github.raw+json", "User-Agent": "vaultchart"})
        try:
            with open_url(request, timeout=10) as answer:
                body = answer.read()
            folder.mkdir(parents=True, exist_ok=True)
            fresh = path.with_suffix(".new")
            fresh.write_bytes(body)
            fresh.replace(path)
        except urllib.error.HTTPError as e:
            if e.code == 404 and name == "journal.json":        # there is none until the first entry is written
                path.unlink(missing_ok=True)
            elif read is None:
                raise OSError(f"the private file {name} could not be read (GitHub said {e.code})") from None
        except OSError:
            if read is None:
                raise
        _private[name] = (now(), path)
        return path


def file(name):
    """The version of a data file (the valuation models, the memos) to use in place of the repo's, or None to use the repo's.

    That is the fixture's, or the owner's private one. A hosted copy with no private repo set gets a path where nothing is: samples must not pass for real."""
    if fixture:
        return fixture.path(name)
    if name not in PRIVATE:
        return None
    if os.environ.get("PRIVATE_DATA_REPO"):
        return _read_private(name, Path(tempfile.gettempdir()) / "vaultchart-private")
    return Path(tempfile.gettempdir()) / "vaultchart-private-not-set" / name if os.environ.get("VERCEL_ENV") == "production" else None


def _refuse_outside():
    """Let sockets reach this machine only. A saved answer that is missing then fails loudly instead of going online."""
    def local(host):
        host = host.decode() if isinstance(host, bytes) else host
        return host in (None, "", "localhost", "::1", "0.0.0.0", "::") or str(host).startswith("127.") or str(host) == socket.gethostname()

    def guard(real, host_of):
        def call(*args, **kwargs):
            host = host_of(args)
            if not local(host):
                REFUSED.append(str(host))
                raise OSError(f"fixture mode makes no outside request ({host})")
            return real(*args, **kwargs)
        return call

    address = lambda args: args[1][0] if isinstance(args[1], tuple) else None        # (socket, (host, port))
    socket.getaddrinfo = guard(socket.getaddrinfo, lambda args: args[0])
    for name in ("connect", "connect_ex"):
        setattr(socket.socket, name, guard(getattr(socket.socket, name), address))


if fixture:
    _refuse_outside()
