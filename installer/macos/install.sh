#!/bin/sh
# SlideKit opener for macOS (per user, no admin).
#   ./install.sh             build ~/Applications/SlideKit Opener.app and make it the .html default
#   ./install.sh --uninstall
# SlideKit projects open in the editor; other pages go to the browser that was the default before.
set -eu

APP="$HOME/Applications/SlideKit Opener.app"
CONF="$HOME/Library/Application Support/SlideKit"
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

# Set the default handler for a content type through LaunchServices (no extra tools needed).
set_default() {
  /usr/bin/osascript -l JavaScript - "$1" "$2" <<'EOF' >/dev/null
ObjC.import('CoreServices');
function run(argv) {
  const bundle = argv[0];
  for (const uti of ['public.html', 'public.xhtml']) $.LSSetDefaultRoleHandlerForContentType(uti, $.kLSRolesViewer | $.kLSRolesEditor, bundle);
  if (argv[1] === 'url') { /* leave http/https alone: links keep going to the browser */ }
}
EOF
}
current_default() {
  /usr/bin/osascript -l JavaScript <<'EOF'
ObjC.import('CoreServices');
const h = $.LSCopyDefaultRoleHandlerForContentType('public.html', $.kLSRolesAll);
h ? ObjC.unwrap(ObjC.castRefToObject(h)) : '';
EOF
}

if [ "${1:-}" = "--uninstall" ]; then
  previous=$(cat "$CONF/previous-default" 2>/dev/null || echo com.apple.Safari)
  set_default "$previous" file
  rm -rf "$APP" "$CONF"
  echo "SlideKit Opener removed; .html opens with $previous again."
  exit 0
fi

mkdir -p "$CONF" "$HOME/Applications"
current=$(current_default 2>/dev/null || true)
case "$current" in ""|com.slidekit.opener) current=com.apple.Safari;; esac
echo "$current" > "$CONF/previous-default"

# An AppleScript app receives "open" events from Finder and hands the file to a shell router.
src=$(mktemp -d)/opener.applescript
cat > "$src" <<'EOF'
on open theFiles
  repeat with f in theFiles
    do shell script quoted form of (POSIX path of (path to me)) & "Contents/Resources/route.sh " & quoted form of (POSIX path of f)
  end repeat
end open
on run
  display dialog "SlideKit 打开器：双击 HTML 文件时，SlideKit 工程进入编辑器，其他网页用原来的浏览器打开。" buttons {"好"} default button 1
end run
EOF
rm -rf "$APP"
/usr/bin/osacompile -o "$APP" "$src"

cat > "$APP/Contents/Resources/route.sh" <<'EOF'
#!/bin/sh
file="$1"
browser=$(cat "$HOME/Library/Application Support/SlideKit/previous-default" 2>/dev/null || echo com.apple.Safari)
if head -c 8388608 "$file" 2>/dev/null | grep -q 'id="slidekit-project-v1"'; then
  url=$(/usr/bin/python3 -c 'import sys, pathlib; print(pathlib.Path(sys.argv[1]).resolve().as_uri() + "#sk-edit")' "$file" 2>/dev/null \
    || printf 'file://%s#sk-edit' "$(printf '%s' "$file" | sed -e 's/%/%25/g' -e 's/ /%20/g' -e 's/#/%23/g')")
  # "open URL" drops the #fragment for file URLs in some browsers; pass it to the app directly.
  /usr/bin/open -b "$browser" "$url"
else
  /usr/bin/open -b "$browser" "$file"
fi
EOF
chmod +x "$APP/Contents/Resources/route.sh"

# Declare that the app opens HTML, with its own bundle id.
plist="$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier com.slidekit.opener" "$plist" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string com.slidekit.opener" "$plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleName SlideKit Opener" "$plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Delete :CFBundleDocumentTypes" "$plist" 2>/dev/null || true
/usr/libexec/PlistBuddy \
  -c "Add :CFBundleDocumentTypes array" \
  -c "Add :CFBundleDocumentTypes:0 dict" \
  -c "Add :CFBundleDocumentTypes:0:CFBundleTypeName string HTML" \
  -c "Add :CFBundleDocumentTypes:0:CFBundleTypeRole string Viewer" \
  -c "Add :CFBundleDocumentTypes:0:LSHandlerRank string Alternate" \
  -c "Add :CFBundleDocumentTypes:0:LSItemContentTypes array" \
  -c "Add :CFBundleDocumentTypes:0:LSItemContentTypes:0 string public.html" \
  -c "Add :CFBundleDocumentTypes:0:LSItemContentTypes:1 string public.xhtml" \
  "$plist"
/usr/libexec/PlistBuddy -c "Add :LSUIElement bool true" "$plist" 2>/dev/null || true

"$LSREG" -f "$APP"
set_default com.slidekit.opener file
echo "Installed: $APP"
echo "HTML files now open through SlideKit; other pages use $current."
echo "If macOS asks, allow it to open. Uninstall: $0 --uninstall"
