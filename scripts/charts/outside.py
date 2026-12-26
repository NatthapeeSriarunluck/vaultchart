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
import urllib.parse
import urllib.request
from pathlib import Path

FOLDER = os.environ.get("VAULTCHART_FIXTURE")
REFUSED = []                    # addresses something tried to reach in fixture mode; the tests expect this to stay empty
fixture = None
if FOLDER:
    from .fixture import Fixture
    fixture = Fixture(Path(FOLDER))


class NoAnswer(OSError):
    """The site has stopped answering, so it is left alone. This says nothing about what was asked for: do not keep it as "there is none"."""


REST, LATER_REST = 60, 120      # seconds without a request to a site that has stopped answering: the first time, and when it still does not after that
QUICK = 2                       # a request that fails within these seconds (no network, refused) holds nobody up: as good as an answer
TOGETHER = 0.5                  # requests asked at the same moment give up at the same moment too: the first of them waits this long for what the others found


class _Site:
    def __init__(self):
        self.silent = set()     # what it was asked for in vain since it last answered
        self.answered = float("-inf")
        self.rest = 0           # how long it was left alone the last time; 0 when all is well
        self.until = 0.0        # nobody asks it before then; after that anyone may, and one more wait in vain is enough


_sites = {}                     # host -> _Site
_lock = threading.Lock()        # guards all of _sites; never held while waiting for anything


def open_url(request, timeout, opener=None):
    """What urllib's urlopen returns for this request, or the fixture's saved answer to it. Raises NoAnswer, without asking,
    when the site has just let two different requests wait in vain."""
    if fixture:
        return fixture.open(request)
    return _ask(request, timeout, opener.open if opener else urllib.request.urlopen)


def _ask(request, timeout, send):
    address = request if isinstance(request, str) else request.full_url
    host = urllib.parse.urlsplit(address).hostname
    # One symbol that hangs, in however many ways it is asked for, does not speak for all of Yahoo.
    about = address.partition("?")[0] if host.endswith("yahoo.com") else object()
    silence = f"{host} did not answer. It is asked again within {LATER_REST // 60} minutes, or at once with Refresh"
    with _lock:
        site, began = _sites.setdefault(host, _Site()), time.monotonic()
        if began < site.until:
            raise NoAnswer(silence)
    in_vain = False
    try:
        return send(request, timeout=timeout)
    except urllib.error.HTTPError:                  # an answer too, although not the one hoped for
        raise
    except OSError as e:
        at = time.monotonic()
        in_vain = at - began >= QUICK
        if in_vain:
            with _lock:
                if site.answered < began:           # else it answered others meanwhile: the site is well, and only this one hangs
                    site.silent.add(about)
                    if len(site.silent) >= 2 and at >= site.until:
                        site.rest = LATER_REST if site.rest else REST
                        site.until = at + site.rest
            if at >= site.until:
                time.sleep(TOGETHER)
            if at < site.until:
                raise NoAnswer(silence) from e
        raise
    finally:
        if not in_vain:
            _heard_from(site)


def _heard_from(site):
    with _lock:
        site.silent, site.answered, site.rest, site.until = set(), time.monotonic(), 0, 0.0


def ask_again():
    """Forget which sites did not answer: someone pressed Refresh."""
    for site in list(_sites.values()):
        _heard_from(site)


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
