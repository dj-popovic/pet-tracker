#!/usr/bin/env bash
# Starts the whole system in GitHub Codespaces. The first time takes a few minutes.
set -euo pipefail
cd "$(dirname "$0")/.."
# Keeps what is there and adds what is new.
python3 tools/init_env.py
docker compose --profile demo up -d --build --wait
echo "Spremno. Dalje: docs/TESTIRANJE.md"
