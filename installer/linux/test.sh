#!/bin/sh
# Self-test for install.sh in a throwaway HOME: stub xdg-mime and a fake browser that logs its argument.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
export HOME="$t/home" XDG_DATA_HOME="$t/home/.local/share" XDG_CONFIG_HOME="$t/home/.config"
mkdir -p "$HOME" "$t/bin" "$XDG_DATA_HOME/applications"
export PATH="$t/bin:$PATH"
# Stub xdg-mime: remembers the default in a file.
cat > "$t/bin/xdg-mime" <<EOF
#!/bin/sh
if [ "\$1" = query ]; then cat "$t/default" 2>/dev/null; else echo "\$2" > "$t/default"; fi
EOF
cat > "$t/bin/fakebrowser" <<EOF
#!/bin/sh
printf '%s\n' "\$@" >> "$t/log"
EOF
chmod +x "$t/bin/"*
echo fake.desktop > "$t/default"
printf '[Desktop Entry]\nType=Application\nName=Fake\nExec=fakebrowser %%u\n' > "$XDG_DATA_HOME/applications/fake.desktop"

sh "$here/install.sh" >/dev/null
[ "$(cat "$t/default")" = slidekit-open.desktop ] || { echo "FAIL default not set"; exit 1; }

mkdir -p "$t/my deck"
printf '<html><script type="application/json" id="slidekit-project-v1">{}</script>' > "$t/my deck/课件 1.html"
printf '<html><p>plain' > "$t/plain.html"
"$HOME/.local/bin/slidekit-open" "$t/my deck/课件 1.html"
"$HOME/.local/bin/slidekit-open" "$t/plain.html"
first=$(sed -n 1p "$t/log"); second=$(sed -n 2p "$t/log")
case "$first" in "file://$t/my%20deck/"*"1.html#sk-edit") ;; *) echo "FAIL project url: $first"; exit 1;; esac
[ "$second" = "$t/plain.html" ] || { echo "FAIL plain: $second"; exit 1; }

sh "$here/install.sh" --uninstall >/dev/null
[ "$(cat "$t/default")" = fake.desktop ] || { echo "FAIL default not restored"; exit 1; }
[ ! -e "$HOME/.local/bin/slidekit-open" ] || { echo "FAIL opener left behind"; exit 1; }
rm -rf "$t"
echo "Linux opener: install, routing, uninstall passed"
