#!/usr/bin/env sh
# Opens Gradient Studio in your default browser. No install or server needed.
cd "$(dirname "$0")"
if command -v open >/dev/null 2>&1; then open index.html; else xdg-open index.html; fi
