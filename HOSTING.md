# Move Shubh-Travel to Hostinger (domain + VPS)

Goal: **https://shubh-travel.com** on a Hostinger VPS in India, with a permanent database (no data loss on updates), free HTTPS and daily backups.

## Part A – what the owner buys (≈15 minutes)
1. Open **hostinger.com/in** → log in / sign up (use the business email).
2. **VPS:** Hosting → *VPS Hosting* → **KVM 1** (enough to start; KVM 2 if you expect heavy traffic).
   - Period: 12 or 24 months (cheapest per month; check the renewal price).
   - **Location: India** (choose Mumbai if offered).
   - **Operating system: Ubuntu 24.04** (plain OS – *no* control panel / no "OpenLiteSpeed / CloudPanel" template).
   - When asked for a root password, create a strong one and keep it in your password manager. **Do not send it in chat.**
   - Skip paid add-ons (daily backups add-on optional; the app already makes its own daily backups).
3. **Domain:** Domains → search **shubh-travel.com** → buy for 1–2 years. Turn on **WHOIS / privacy protection** (hides your phone and address).
4. Pay (UPI / card) – you get a GST invoice.

## Part B – give Claude access (no password needed)
1. Hostinger hPanel → **VPS → Manage → Settings → SSH keys → Add SSH key**.
2. Name: `shubh-travel-deploy` · paste this public key (safe to share):
   ```
   ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEYm7sutmrmwgZVzpw39AQ3b+ZK9y5CftSw8D6LXmeLy shubh-travel-deploy
   ```
3. Send Claude only the **VPS IP address** (shown on the VPS overview page).

## Part C – Claude sets up the server (≈15 minutes)
`scripts/deploy/setup-vps.sh shubh-travel.com <email>` installs Node 24, the app as an always-on service, nginx, firewall, automatic security updates and a daily backup (03:30 IST, kept 14 days). It creates `/etc/shubh-travel.env` with new secret keys and a new **owner password** (read it yourself in hPanel → VPS → *Browser terminal*: `grep ADMIN_PASSWORD /etc/shubh-travel.env`).

## Part D – connect the domain
hPanel → Domains → shubh-travel.com → **DNS / Nameservers → DNS records**:
| Type | Name | Points to | TTL |
|---|---|---|---|
| A | @ | *VPS IP* | 3600 |
| A | www | *VPS IP* | 3600 |
Delete any old A/CNAME records for @ and www (parking page). DNS usually works within 5–30 minutes.

Then Claude runs `certbot` for free HTTPS (auto-renews) and checks https://shubh-travel.com.

## Part E – after go-live
_Done on Render 23 Nov 2026: domain live as www.shubh-travel.com, canonical + PUBLIC_URL default switched. On the VPS set `PUBLIC_URL=https://www.shubh-travel.com` and `REDIRECT_HOSTS=` (empty)._
- Change the canonical link in `public/index.html` from `https://shubh-travel.onrender.com/` to `https://shubh-travel.com/`, set `PUBLIC_URL=https://shubh-travel.com` (sitemap, SEO pages, live links), and submit `https://shubh-travel.com/sitemap.xml` in Google Search Console and Bing Webmaster Tools.
- Old Render address: keep it for a few days showing a "moved to shubh-travel.com" notice, then delete the Render service.
- Owner logs in at https://shubh-travel.com/#/admin with the new password and sets up 2-step login.
- Updates: `bash /opt/shubh-travel/scripts/deploy/update.sh` (backs up, pulls from GitHub, restarts).
- **Keep a copy of `SECRET_KEY`** (from `/etc/shubh-travel.env`) in your password manager – without it encrypted customer data can't be read if the server is lost.
