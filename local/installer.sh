#!/bin/bash
# Installe la passe quotidienne de Sismo sur le Mac mini (une fois). Réexécutable sans risque.
# macOS interdit aux services launchd de lire ~/Documents : la passe tourne depuis une copie dédiée.
set -euo pipefail
BASE="$HOME/Library/Application Support/sismo"
mkdir -p "$BASE" "$HOME/Library/Logs/sismo"
if [ -d "$BASE/depot/.git" ]; then git -C "$BASE/depot" pull -q; else git clone -q https://github.com/Famickael/sismo.git "$BASE/depot"; fi
[ -x "$BASE/venv/bin/python" ] || python3 -m venv "$BASE/venv"
"$BASE/venv/bin/pip" install -q -r "$BASE/depot/requirements.txt"
PLIST="$HOME/Library/LaunchAgents/local.sismo.plist"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>local.sismo</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$BASE/depot/local/sismo_local.sh</string></array>
  <key>StartCalendarInterval</key><array>
    <dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>7</integer></dict>
    <dict><key>Hour</key><integer>9</integer><key>Minute</key><integer>7</integer></dict>
    <dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>7</integer></dict>
    <dict><key>Hour</key><integer>18</integer><key>Minute</key><integer>7</integer></dict>
  </array>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/sismo/launchd.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/sismo/launchd.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/local.sismo" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Passe quotidienne installée (7 h 07, rattrapages 9 h 07, 12 h 07, 18 h 07). Journaux : ~/Library/Logs/sismo/"
