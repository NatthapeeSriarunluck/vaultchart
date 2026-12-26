"""The owner's memos and models come from a private repo (scripts/charts/outside.py), and the samples in this one never pass for them."""
import io
import json
import urllib.error

import pytest

import scripts.charts.__main__ as app
from scripts.charts import outside


@pytest.fixture
def hosted(monkeypatch, tmp_path):
    """A hosted copy with a private repo. `answers` holds what GitHub gives for each file: bytes, or an error to raise."""
    clock, asked, answers = [1000.0], [], {}

    def open_url(request, timeout, opener=None):
        asked.append(request)
        got = answers[request.full_url.rsplit("/", 1)[1]]
        if isinstance(got, Exception):
            raise got
        return io.BytesIO(got)
    monkeypatch.setattr(outside, "open_url", open_url)
    monkeypatch.setattr(outside, "now", lambda: clock[0])
    monkeypatch.setattr(outside, "_private", {})
    monkeypatch.setattr(outside.tempfile, "gettempdir", lambda: str(tmp_path))
    monkeypatch.setenv("VERCEL_ENV", "production")
    monkeypatch.setenv("PRIVATE_DATA_REPO", "someone/private")
    monkeypatch.setenv("PRIVATE_DATA_TOKEN", "a-token")
    hosted.clock, hosted.asked, hosted.answers = clock, asked, answers
    return hosted


def refused(code):
    return urllib.error.HTTPError("https://api.github.com", code, "no", {}, None)


def test_a_private_file_is_read_with_the_token_and_kept_for_ten_minutes(hosted):
    hosted.answers["theses.json"] = b'{"stocks": 1}'
    assert json.loads(outside.file("theses.json").read_text()) == {"stocks": 1}
    hosted.answers["theses.json"] = b'{"stocks": 2}'
    assert json.loads(outside.file("theses.json").read_text()) == {"stocks": 1} and len(hosted.asked) == 1
    hosted.clock[0] += outside.KEPT
    assert json.loads(outside.file("theses.json").read_text()) == {"stocks": 2}
    ask = hosted.asked[0]
    assert ask.full_url == "https://api.github.com/repos/someone/private/contents/scripts/thesis/theses.json" and ask.get_header("Authorization") == "Bearer a-token"


@pytest.mark.parametrize("error", [refused(500), refused(401), refused(404), OSError("no network")], ids=["500", "401", "404", "offline"])
def test_a_failed_reading_keeps_the_last_good_copy_and_without_one_says_so(hosted, error):
    hosted.answers["theses.json"] = error
    with pytest.raises(OSError):
        outside.file("theses.json")
    hosted.answers["theses.json"] = b"{}"
    assert outside.file("theses.json").read_text() == "{}"
    hosted.answers["theses.json"] = error
    hosted.clock[0] += outside.KEPT
    assert outside.file("theses.json").read_text() == "{}"


def test_no_journal_yet_is_an_empty_one_and_one_that_cannot_be_read_is_not(hosted):
    hosted.answers["journal.json"] = refused(404)
    assert app.journal_file() == []
    hosted.clock[0] += outside.KEPT
    outside._private.clear()
    hosted.answers["journal.json"] = refused(500)
    assert app.journal_file() is None


def test_a_live_site_with_no_private_repo_never_shows_the_samples(hosted, monkeypatch):
    monkeypatch.delenv("PRIVATE_DATA_REPO")
    source = app.memo_source([])
    assert (source.file, source.models, source.reason, hosted.asked) == (None, None, "the memo file is not here", [])
    assert app.fair_values(["AAPL"])[0] == {}
    monkeypatch.delenv("VERCEL_ENV")
    assert outside.file("theses.json") is None               # on one's own machine the repo's files are used
