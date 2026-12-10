#!/usr/bin/env bash
# Atualiza robô e Evolution mantendo dados e conexão. Uso: bash atualizar.sh
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
docker compose pull -q postgres redis evolution-api
docker compose up -d --build
docker image prune -f >/dev/null
docker compose ps
