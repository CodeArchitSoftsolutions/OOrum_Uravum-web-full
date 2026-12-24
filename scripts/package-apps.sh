#!/usr/bin/env bash
# Packages one app into .clouddeploy-artifact/ as a cPanel Passenger-ready bundle.
# Usage: bash scripts/package-apps.sh backend|cms|frontend
# Runs on Linux (GitHub Actions ubuntu runner).
set -euo pipefail

APP="${1:?usage: package-apps.sh backend|cms|frontend}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/.clouddeploy-artifact"
rm -rf "$OUT"
mkdir -p "$OUT"

log() { echo "    $*"; }

# Strip build-machine absolute paths baked into JS/JSON manifests so the bundle
# is portable to the cPanel host.
strip_root_paths() {
  local sub="$1"
  find "$OUT" -type f \( -name "*.js" -o -name "*.json" -o -name "*.html" \) -print0 2>/dev/null \
    | xargs -0 -r grep -l "$ROOT" 2>/dev/null \
    | xargs -r -e sed -i -e "s|$ROOT/$sub/||g" -e "s|$ROOT/||g" -e "s|$ROOT||g" || true
}

START_JS='const p=require("path"),M=require("module"),_r=M._resolveFilename.bind(M);
M._resolveFilename=function(r,...a){
  if(!r.startsWith(".")&&!r.startsWith("/")&&!r.startsWith("node:")){
    try{return _r(p.join(__dirname,"_modules",r),...a)}catch(e){}
  }
  return _r(r,...a)
};
process.env.NODE_PATH=p.join(__dirname,"_modules");
M._initPaths();
require("./server.js");'

package_next() { # $1=srcdir $2=appdir-name $3=htaccess-app-root $4=htaccess-nodebin $5=startup(start.js|server.js)
  local SRC="$ROOT/$1" STANDALONE
  STANDALONE="$SRC/.next/standalone/$2"
  [ -d "$STANDALONE" ] || STANDALONE="$SRC/.next/standalone"
  [ -d "$STANDALONE" ] || { echo "standalone output not found for $1" >&2; exit 1; }
  cp -a "$STANDALONE/." "$OUT/"
  # env files are never shipped in the artifact — the server's own .env* is preserved on deploy
  rm -f "$OUT"/.env "$OUT"/.env.* 2>/dev/null || true
  mkdir -p "$OUT/.next/static"
  cp -a "$SRC/.next/static/." "$OUT/.next/static/"
  # standalone already ships a public/ dir — merge contents, don't nest public/public
  [ -d "$SRC/public" ] && { mkdir -p "$OUT/public" && cp -a "$SRC/public/." "$OUT/public/"; }
  strip_root_paths "$1"
  [ -d "$OUT/node_modules" ] && mv "$OUT/node_modules" "$OUT/_modules"
  rm -f "$OUT/app.js"
  if [ "$5" = "start.js" ]; then
    printf '%s\n' "$START_JS" > "$OUT/start.js"
  fi
  cat > "$OUT/.htaccess" <<EOF
# DO NOT REMOVE. CLOUDLINUX PASSENGER CONFIGURATION BEGIN
PassengerAppRoot "$3"
PassengerBaseURI "/"
PassengerNodejs "$4"
PassengerAppType node
PassengerStartupFile $5
# DO NOT REMOVE. CLOUDLINUX PASSENGER CONFIGURATION END
Options -Indexes
PassengerEnabled on
EOF
  log "packaged $1 -> $OUT"
}

case "$APP" in
  backend)
    BE="$ROOT/backend"
    # prisma schema must sit at backend/prisma for the postinstall generate step
    [ -d "$BE/prisma" ] || cp -r "$ROOT/prisma" "$BE/prisma"
    log "installing backend production deps"
    (cd "$BE" && npm ci --omit=dev)
    mkdir -p "$OUT"
    cp -r "$BE/dist" "$OUT/dist"
    cp "$BE/app.js" "$BE/package.json" "$OUT/"
    [ -f "$BE/package-lock.json" ] && cp "$BE/package-lock.json" "$OUT/"
    cp -r "$BE/prisma" "$OUT/prisma"
    cp -r "$BE/node_modules" "$OUT/node_modules"
    mkdir -p "$OUT/uploads"
    log "packaged backend -> $OUT"
    ;;
  cms)
    package_next "publisher-dashboard" "publisher-dashboard" \
      "/home/oorumur1/public_html/cms" \
      "/home/oorumur1/nodevenv/public_html/cms/22/bin/node" "start.js"
    ;;
  frontend)
    package_next "frontend" "frontend" \
      "/home/oorumur1/public_html/frontend" \
      "/home/oorumur1/nodevenv/public_html/frontend/22/bin/node" "server.js"
    ;;
  *) echo "unknown app: $APP" >&2; exit 1 ;;
esac

du -sh "$OUT" | sed 's/^/    artifact size: /'
