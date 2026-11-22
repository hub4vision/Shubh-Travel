#!/usr/bin/env bash
# Deploy the latest code from GitHub on the VPS (data and secrets are kept). Run as root: bash update.sh
set -euo pipefail
cd /opt/shubh-travel
/usr/local/bin/shubh-travel-backup            # safety backup first
git pull --ff-only
npm ci --omit=dev
chown -R shubh:shubh /opt/shubh-travel
systemctl restart shubh-travel
sleep 2
curl -fsS -o /dev/null -w "health %{http_code}\n" http://127.0.0.1:3000/api/config
git log --oneline -1
