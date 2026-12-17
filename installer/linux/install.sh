#!/bin/sh
# SlideKit opener for Linux (per user, no root).
#   ./install.sh            install and make it the default for .html
#   ./install.sh --uninstall
# Double-clicked SlideKit projects open in the editor; other pages go to the browser that was the
# default before installing.
set -eu

BIN="$HOME/.local/bin"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/slidekit"
OPENER="$BIN/slidekit-open"
DESKTOP="$APPS/slidekit-open.desktop"

if [ "${1:-}" = "--uninstall" ]; then
  previous=$(cat "$CONF/previous-default" 2>/dev/null || true)
  if [ -n "$previous" ]; then
    xdg-mime default "$previous" text/html application/xhtml+xml 2>/dev/null || true
  fi
  rm -f "$OPENER" "$DESKTOP"
  rm -rf "$CONF"
  update-desktop-database "$APPS" 2>/dev/null || true
  echo "SlideKit opener removed."
  exit 0
fi

command -v xdg-mime >/dev/null || { echo "xdg-mime is required (package xdg-utils)."; exit 1; }
mkdir -p "$BIN" "$APPS" "$CONF"

# Remember the current default so plain pages still go there (and uninstall can restore it).
current=$(xdg-mime query default text/html 2>/dev/null || true)
if [ -n "$current" ] && [ "$current" != "slidekit-open.desktop" ]; then
  echo "$current" > "$CONF/previous-default"
fi

cat > "$OPENER" <<'EOF'
#!/bin/sh
# Routes an HTML file: SlideKit projects into the editor, anything else to the previous browser.
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/slidekit"
file="$1"
case "$file" in file://*) file=$(printf '%s' "${file#file://}" | sed 's/%\([0-9A-Fa-f][0-9A-Fa-f]\)/\\x\1/g' | xargs -0 printf '%b');; esac
desktop=$(cat "$CONF/previous-default" 2>/dev/null || true)

# Find the browser command from the previous default's .desktop file.
browser_exec() {
  for dir in "${XDG_DATA_HOME:-$HOME/.local/share}/applications" /usr/local/share/applications /usr/share/applications /var/lib/flatpak/exports/share/applications "$HOME/.local/share/flatpak/exports/share/applications"; do
    if [ -n "$desktop" ] && [ -f "$dir/$desktop" ]; then
      grep -m1 '^Exec=' "$dir/$desktop" | sed -e 's/^Exec=//' -e 's/ *%[fFuU]//g' -e 's/ *%[a-zA-Z]//g'
      return
    fi
  done
  for b in firefox google-chrome chromium chromium-browser microsoft-edge brave-browser; do
    command -v "$b" >/dev/null && { echo "$b"; return; }
  done
}
cmd=$(browser_exec)
[ -n "$cmd" ] || { echo "No browser found." >&2; exit 1; }

# The project data sits after inlined CSS/JS: search the first 8 MB.
if head -c 8388608 "$file" 2>/dev/null | grep -q 'id="slidekit-project-v1"'; then
  abs=$(cd "$(dirname "$file")" && pwd)/$(basename "$file")
  url="file://$(printf '%s' "$abs" | sed -e 's/%/%25/g' -e 's/ /%20/g' -e 's/#/%23/g' -e 's/?/%3F/g')#sk-edit"
  eval "set -- $cmd"; exec "$@" "$url"
else
  eval "set -- $cmd"; exec "$@" "$file"
fi
EOF
chmod +x "$OPENER"

cat > "$DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=SlideKit 打开器
Comment=SlideKit 工程用编辑器打开，其他网页用原来的浏览器打开
Exec=$OPENER %f
Icon=text-html
MimeType=text/html;application/xhtml+xml;
NoDisplay=true
Terminal=false
EOF

update-desktop-database "$APPS" 2>/dev/null || true
xdg-mime default slidekit-open.desktop text/html application/xhtml+xml
echo "Installed. HTML files now open through SlideKit; other pages use: ${current:-the first browser found}."
echo "Uninstall: $0 --uninstall"
