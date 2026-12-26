#!/bin/sh
# The checks of a pull request, inside the preview build that Vercel makes of it anyway (buildCommand in vercel.json). One that fails fails
# the build, and the pull request shows it. The live site is built without them. Left out, and still for the gate on one's own machine
# before a merge: the browser tests, and the counts of colours and type escapes, which need main to compare with and Vercel removes .git.
set -e
python3 -m venv /tmp/checks
/tmp/checks/bin/pip install -q --disable-pip-version-check pytest pytest-xdist pyyaml openpyxl
export PYTHONUTF8=1 PYTEST_ADDOPTS="-n auto --dist loadfile -p no:cacheprovider"

# Some tests ask git which files there are, so the build gets a repo of one commit for as long as the checks run.
export GIT_AUTHOR_NAME=checks GIT_AUTHOR_EMAIL=checks@localhost GIT_COMMITTER_NAME=checks GIT_COMMITTER_EMAIL=checks@localhost
git init -q
git add -A
git commit -q -m "what Vercel builds"

/tmp/checks/bin/python -m scripts.charts.gate --quick HEAD
rm -rf .git scripts/charts/dist/assets/probe.js # the gate has built the app; probe.js is only for use by hand
