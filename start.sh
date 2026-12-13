#!/usr/bin/env sh
# Start the obs-widgets server (Linux/macOS). Now playing on Linux needs playerctl.
cd "$(dirname "$0")" && exec node server.js
