#!/usr/bin/env bash
# One-time setup of Shubh-Travel on a fresh Ubuntu 24.04 VPS (e.g. Hostinger KVM 1).
# Run as root:   bash setup-vps.sh shubh-travel.com owner-email@example.com
# Safe to run again: it never overwrites the existing secrets file or database.
set -euo pipefail

DOMAIN="${1:?usage: setup-vps.sh <domain> <email for SSL notices>}"
EMAIL="${2:?usage: setup-vps.sh <domain> <email for SSL notices>}"
APP_DIR=/opt/shubh-travel
DATA_DIR=/var/lib/shubh-travel
ENV_FILE=/etc/shubh-travel.env
REPO=https://github.com/hub4vision/Shubh-Travel.git

echo "== 1/8 System packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl git nginx ufw sqlite3 certbot python3-certbot-nginx unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades || true   # automatic security updates

echo "== 2/8 Node.js 24"
if ! node -v 2>/dev/null | grep -q '^v24'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "== 3/8 App user and folders"
id shubh >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin shubh
mkdir -p "$DATA_DIR/uploads" /var/backups/shubh-travel
chown -R shubh:shubh "$DATA_DIR"
chmod 750 "$DATA_DIR"

echo "== 4/8 App code"
if [ -d "$APP_DIR/.git" ]; then git -C "$APP_DIR" pull --ff-only; else git clone "$REPO" "$APP_DIR"; fi
cd "$APP_DIR" && npm ci --omit=dev
chown -R shubh:shubh "$APP_DIR"

echo "== 5/8 Secrets (created once, never printed)"
if [ ! -f "$ENV_FILE" ]; then
  umask 077
  cat > "$ENV_FILE" <<EOF
NODE_ENV=production
PORT=3000
TZ=Asia/Kolkata
DATA_DIR=$DATA_DIR
PUBLIC_URL=https://$DOMAIN
SECRET_KEY=$(openssl rand -hex 32)
GPS_DEVICE_KEY=$(openssl rand -hex 16)
ADMIN_PASSWORD=$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)
# OTP is shown on screen until an SMS / email gateway is set (then set SHOW_OTP=0)
SHOW_OTP=1
EOF
  chown root:shubh "$ENV_FILE"; chmod 640 "$ENV_FILE"
  echo "   Created $ENV_FILE  (owner password: sudo grep ADMIN_PASSWORD $ENV_FILE)"
  echo "   IMPORTANT: keep a copy of SECRET_KEY somewhere safe – without it the encrypted customer data cannot be read."
else
  echo "   $ENV_FILE already exists – kept as is"
fi

echo "== 6/8 Always-on service"
cat > /etc/systemd/system/shubh-travel.service <<EOF
[Unit]
Description=Shubh-Travel cab booking
After=network-online.target
Wants=network-online.target

[Service]
User=shubh
Group=shubh
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=/usr/bin/node server/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA_DIR
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now shubh-travel
sleep 2; systemctl --no-pager --lines=5 status shubh-travel || true

echo "== 7/8 Web server (nginx) + firewall"
cat > /etc/nginx/sites-available/shubh-travel <<EOF
server {
  listen 80;
  listen [::]:80;
  server_name $DOMAIN www.$DOMAIN;
  client_max_body_size 5m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 60s;
  }
}
EOF
ln -sf /etc/nginx/sites-available/shubh-travel /etc/nginx/sites-enabled/shubh-travel
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
ufw allow OpenSSH >/dev/null; ufw allow 'Nginx Full' >/dev/null; ufw --force enable

echo "== 8/8 Daily backup (03:30 IST, keeps 14 days)"
cat > /usr/local/bin/shubh-travel-backup <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
D=/var/backups/shubh-travel; T=$(date +%Y%m%d-%H%M)
sqlite3 /var/lib/shubh-travel/shubh-travel.db ".backup '$D/db-$T.sqlite'"
tar -czf "$D/uploads-$T.tar.gz" -C /var/lib/shubh-travel uploads
find "$D" -type f -mtime +14 -delete
EOF
chmod 750 /usr/local/bin/shubh-travel-backup
echo "30 3 * * * root /usr/local/bin/shubh-travel-backup" > /etc/cron.d/shubh-travel-backup

echo
echo "Done. App: http://$(curl -s -4 ifconfig.me || echo SERVER-IP)  (via nginx)"
echo "Next, once $DOMAIN points to this server (DNS A records for @ and www):"
echo "  certbot --nginx -d $DOMAIN -d www.$DOMAIN --redirect -m $EMAIL --agree-tos -n"
