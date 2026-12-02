#!/bin/zsh
# Ad-hoc signs the installed Collectif Badge app, clears the quarantine flag and
# registers it with Gatekeeper and the macOS Application Firewall, so that the
# unsigned build opens from Finder and can reach NoctuList.
#
# Usage:
#   sudo zsh "/Applications/Collectif Badge.app/Contents/Resources/scripts/sign-and-allow.sh"
#
# Run this once after (re-)installing the app from the DMG.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_FROM_BUNDLE="${SCRIPT_DIR%/Contents/Resources/scripts}"
APP_DEFAULT="/Applications/Collectif Badge.app"
APP="$APP_DEFAULT"

if [[ "$SCRIPT_DIR" == *"/Contents/Resources/scripts" ]] && [ -d "$APP_FROM_BUNDLE" ]; then
  APP="$APP_FROM_BUNDLE"
fi

FIREWALL="/usr/libexec/ApplicationFirewall/socketfilterfw"

if [ ! -d "$APP" ]; then
  echo "Error: '$APP' not found."
  echo "Make sure Collectif Badge.app is installed in /Applications."
  exit 1
fi

echo "==> Ad-hoc signing $APP …"
codesign --deep --force -s - "$APP"
echo "    Done."

echo ""
echo "==> Removing quarantine flag (if present) …"
xattr -rd com.apple.quarantine "$APP" 2>/dev/null || true
echo "    Done."

echo ""
echo "==> Registering with Gatekeeper (allows Finder launch on macOS 15+) …"
spctl --add "$APP" 2>/dev/null && echo "    Registered." || echo "    Note: spctl --add failed (requires sudo on macOS 15). See below."

echo ""
echo "==> Adding to Application Firewall …"
"$FIREWALL" --add "$APP"
"$FIREWALL" --unblockapp "$APP"
echo "    Done."

echo ""
echo "==> Restarting Application Firewall …"
launchctl stop  com.apple.alf.agent 2>/dev/null || true
launchctl start com.apple.alf.agent 2>/dev/null || true
echo "    Done."

echo ""
echo "All set."
echo ""
echo "If the app still does not open from Finder (bounces in dock and disappears):"
echo "  1. Open System Settings → Privacy & Security"
echo "  2. Scroll down to the Security section"
echo "  3. Click 'Open Anyway' next to 'Collectif Badge was blocked'"
echo "  4. Enter your password, then click 'Open'"
echo "This is a one-time step required by macOS 15 (Sequoia) for non-App-Store apps."
