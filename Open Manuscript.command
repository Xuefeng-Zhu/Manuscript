#!/bin/zsh
# Double-click to open Manuscript. Pass --no-open to skip the browser.

cd -- "${0:A:h}" || exit 1

url='http://127.0.0.1:5196'
open_browser=1
child=''

fail() {
  print -u2 -r -- "
Manuscript could not start.
$1"
  exit 1
}

for arg in "$@"; do
  case $arg in
    --no-open) open_browser=0 ;;
    *) fail "Unknown option: $arg (only --no-open is supported)." ;;
  esac
done

fetch() {
  curl -q -fsS --noproxy '*' --max-time 2 "$url$1" 2>/dev/null
}

is_manuscript() {
  local body page
  body=$(fetch /api/status) || return 1
  print -r -- "$body" | grep -Eq '^[[:space:]]*\{[[:space:]]*"live"[[:space:]]*:[[:space:]]*(true|false)[[:space:]]*\}[[:space:]]*$' || return 1
  page=$(fetch /) || return 1
  print -r -- "$page" | tr '\r\n' '  ' | grep -Eiq '<title[^>]*>[^<]*Manuscript'
}

show() {
  (( open_browser )) || return 0
  open "$url/" || print -r -- "Open $url in your browser."
}

node_ok() {
  node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 14) ? 0 : 1)' 2>/dev/null
}

cleanup() {
  trap '' INT TERM HUP
  [[ -n $child ]] || return 0
  kill -TERM $child 2>/dev/null
  for _ in {1..20}; do
    kill -0 $child 2>/dev/null || break
    sleep 0.1
  done
  kill -KILL $child 2>/dev/null
  wait $child 2>/dev/null
  child=''
}

if is_manuscript; then
  print -r -- "Manuscript is already running at $url"
  show
  exit 0
fi

if ! node_ok; then
  original_path=$PATH
  for dir in /opt/homebrew/bin /usr/local/bin /opt/homebrew/opt/node@22/bin /usr/local/opt/node@22/bin; do
    PATH="$dir:$original_path"
    node_ok && break
  done
  node_ok || fail 'Install Node.js 22.14 or newer from https://nodejs.org, then open this file again.'
fi

[[ -f node_modules/vite/bin/vite.js && -d node_modules/@vitejs/plugin-react ]] ||
  fail 'Dependencies are missing. In Terminal, go to this folder and run: npm install'
[[ -f dist/index.html ]] ||
  fail 'The built app is missing. In Terminal, go to this folder and run: npm run build'

trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM
trap 'cleanup; exit 129' HUP

print -r -- 'Starting Manuscript...'
node ./node_modules/vite/bin/vite.js preview --host 127.0.0.1 &
child=$!

ready=0
for _ in {1..60}; do
  kill -0 $child 2>/dev/null || break
  if is_manuscript && kill -0 $child 2>/dev/null; then
    ready=1
    break
  fi
  sleep 0.5
done

(( ready )) || fail 'The server did not become ready. See any message above. If port 5196 is in use, close the other app and try again.'

print -r -- "Manuscript is running at $url
Keep this window open. Press Ctrl-C to stop."
show
wait $child
exit_code=$?
child=''
exit $exit_code
