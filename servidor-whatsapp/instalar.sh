#!/usr/bin/env bash
# =====================================================================
#  Instalação do servidor de WhatsApp do salão (Ubuntu 22.04/24.04)
#  Uso:  bash instalar.sh
# =====================================================================
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
verde() { printf '\033[1;32m%s\033[0m\n' "$*"; }
erro() { printf '\033[1;31m%s\033[0m\n' "$*"; exit 1; }

[ "$(id -u)" = "0" ] || erro "Rode como root (sudo bash instalar.sh)."

verde "1/5  Atualizando o sistema e ativando atualizações de segurança automáticas…"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl openssl ufw unattended-upgrades >/dev/null
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true
timedatectl set-timezone America/Sao_Paulo || true

verde "2/5  Instalando Docker…"
if ! command -v docker >/dev/null 2>&1; then curl -fsSL https://get.docker.com | sh >/dev/null; fi
systemctl enable --now docker >/dev/null

# memória extra (swap) para não travar em picos
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

verde "3/5  Conferindo a chave do Firebase…"
if [ ! -f service-account.json ] && [ -f /root/service-account.json ]; then cp /root/service-account.json .; fi
[ -f service-account.json ] || erro "Arquivo service-account.json não encontrado. Envie ele para esta pasta (veja o guia)."
grep -q '"type": *"service_account"' service-account.json || erro "service-account.json inválido (baixe de novo no Firebase → Contas de serviço)."
PROJECT=$(grep -o '"project_id": *"[^"]*"' service-account.json | cut -d'"' -f4)
echo "    Projeto Firebase: $PROJECT"
chmod 600 service-account.json

verde "4/5  Gerando configuração e senhas…"
if [ ! -f .env ]; then
  BOOKING_URL="${BOOKING_URL:-}"
  SALON_NAME="${SALON_NAME:-}"
  [ -n "$BOOKING_URL" ] || read -rp "    Link da página de agendamento (ex.: https://julyzanin.com.br/agendar.html): " BOOKING_URL
  [ -n "$SALON_NAME" ] || read -rp "    Nome do salão [July Zanin]: " SALON_NAME
  SALON_NAME="${SALON_NAME:-July Zanin}"
  INSTANCE=$(echo "$SALON_NAME" | iconv -f utf8 -t ascii//TRANSLIT 2>/dev/null | tr -cd '[:alnum:]' | tr '[:upper:]' '[:lower:]')
  cat > .env <<ENV
SALON_NAME=${SALON_NAME}
INSTANCE_NAME=${INSTANCE:-salao}
BOOKING_URL=${BOOKING_URL}
EVOLUTION_VERSION=v2.3.7
EVOLUTION_API_KEY=$(openssl rand -hex 24)
POSTGRES_PASSWORD=$(openssl rand -hex 24)
WEBHOOK_TOKEN=$(openssl rand -hex 24)
CAMPAIGN_DAILY_CAP=150
# Sinal via Pix automático (opcional): Access Token de produção do Mercado Pago
MP_ACCESS_TOKEN=
MP_PAYER_EMAIL=
# Plano do sistema quando não houver settings/plan no Firebase: individual, expansao ou plus
PLAN_DEFAULT=plus
ENV
  chmod 600 .env
else
  echo "    .env já existe — mantendo as senhas atuais."
fi

# firewall: só SSH aberto (nada do WhatsApp fica exposto na internet)
ufw allow OpenSSH >/dev/null
ufw --force enable >/dev/null

verde "5/5  Subindo os serviços (a primeira vez leva alguns minutos)…"
docker compose pull -q postgres redis evolution-api
docker compose up -d --build

echo; echo "    Aguardando o robô se conectar ao Firebase…"
for i in $(seq 1 30); do
  sleep 4
  if docker compose logs robo 2>/dev/null | grep -q "conexão:\|webhook ouvindo"; then break; fi
done
docker compose ps
echo
verde "Pronto! Agora abra o painel → WhatsApp → Conectar e escaneie o QR code com o celular do salão."
echo "Ver o que o robô está fazendo:   cd $(pwd) && docker compose logs -f robo"
