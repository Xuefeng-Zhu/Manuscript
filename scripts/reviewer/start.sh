#!/bin/sh
set -eu
cd -P "$(dirname "$0")"
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
export PATH
if ! command -v node >/dev/null; then
  echo "Install Node.js 22.14 or later, then reopen Manuscript." >&2
  exit 1
fi
exec node ./launch.mjs "$@"
