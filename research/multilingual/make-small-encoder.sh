#!/bin/sh
# Makes the small English and Hindi model from the original, MIT-licensed files.
#
#   sh research/multilingual/make-small-encoder.sh NEW_FOLDER
#
# Needs Python 3.10 or 3.11 (PYTHON=... to choose one), the internet and 1.5 GB.
# The Python packages go into NEW_FOLDER too. Stops if any file is not the pinned one.
set -eu
[ $# -eq 1 ] || { echo 'usage: make-small-encoder.sh NEW_FOLDER' >&2; exit 2; }
[ ! -e "$1" ] || { echo 'the folder already exists' >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
"${PYTHON:-python3.11}" -m venv "$1/venv"
"$1/venv/bin/python" -m pip install -q --disable-pip-version-check --only-binary :all: -r "$here/requirements.txt"
"$1/venv/bin/python" "$here/make-small-encoder.py" "$1"
