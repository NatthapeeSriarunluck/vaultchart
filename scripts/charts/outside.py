"""The one door to everything outside this machine: web requests, the clock, keys, and where saved copies are kept.

Normally these do the ordinary thing. With VAULTCHART_FIXTURE set to a fixture folder (tests/charts/fixtures), every
answer comes from that folder instead, the clock stands still at the fixture's own date, .env.local is not read, and any
request that still tries to leave this machine is refused and written down in REFUSED. Tests and screenshots run this way.
"""
import os
import shutil
import socket
import tempfile
import time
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


def file(name):
    """The fixture's own version of a data file (the valuation models, the memos), or None to use the repo's."""
    return fixture.path(name) if fixture else None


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
