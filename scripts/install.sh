#!/usr/bin/env bash
# Install `sdlc` on your PATH (no sudo).
#
#   ./scripts/install.sh              # install
#   ./scripts/install.sh --uninstall  # remove
#
# Folder: $SDLC_INSTALL_DIR (default ~/.local/bin)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL_DIR="${SDLC_INSTALL_DIR:-$HOME/.local/bin}"
TARGET="$INSTALL_DIR/sdlc"
MARKER="# added by sdlc installer"

say() { printf '\033[1;32m[sdlc]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[sdlc]\033[0m %s\n' "$*" >&2; }

shell_rc() {
  case "$(basename "${SHELL:-bash}")" in
    zsh) echo "$HOME/.zshrc" ;;
    bash) [ "$(uname)" = "Darwin" ] && echo "$HOME/.bash_profile" || echo "$HOME/.bashrc" ;;
    fish) echo "$HOME/.config/fish/config.fish" ;;
    *) echo "$HOME/.profile" ;;
  esac
}

path_line() {
  if [ "$(basename "${SHELL:-bash}")" = "fish" ]; then
    echo "fish_add_path $INSTALL_DIR $MARKER"
  else
    echo "export PATH=\"$INSTALL_DIR:\$PATH\" $MARKER"
  fi
}

case "${1:-}" in
  -h|--help)
    sed -n '2,8p' "$0"
    exit 0
    ;;
  --uninstall)
    rm -f "$TARGET" && say "removed $TARGET"
    RC="$(shell_rc)"
    if [ -f "$RC" ] && grep -qF "$MARKER" "$RC"; then
      grep -vF "$MARKER" "$RC" > "$RC.sdlc-tmp" && mv "$RC.sdlc-tmp" "$RC"
      say "removed PATH line from $RC"
    fi
    exit 0
    ;;
  "") ;;
  *)
    warn "Unknown option: $1 (use --uninstall or --help)"
    exit 1
    ;;
esac

command -v node >/dev/null 2>&1 || {
  warn "Node.js 22+ is required. Install it, then rerun."
  exit 1
}

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 22 ]; then
  warn "Node.js 22+ required (found $(node --version))"
  exit 1
fi

chmod +x "$ROOT/bin/sdlc.mjs"
mkdir -p "$INSTALL_DIR"

# Small wrapper so upgrades = just pull the repo; no copy of a binary to refresh.
cat > "$TARGET" <<EOF
#!/usr/bin/env sh
exec node --strip-types "$ROOT/src/cli.ts" "\$@"
EOF
chmod +x "$TARGET"
say "installed $TARGET → $ROOT"

RC="$(shell_rc)"
if ! echo ":$PATH:" | grep -q ":$INSTALL_DIR:"; then
  if [ -f "$RC" ] && grep -qF "$MARKER" "$RC"; then
    say "PATH already configured in $RC"
  else
    mkdir -p "$(dirname "$RC")"
    printf '\n%s\n' "$(path_line)" >> "$RC"
    say "added $INSTALL_DIR to PATH in $RC"
    warn "open a new terminal (or: source $RC) then run: sdlc --help"
  fi
else
  say "PATH already includes $INSTALL_DIR"
fi

say "done. Next:"
say "  cd your-project && sdlc init && sdlc run --engine mock --source unstaged"
