#!/bin/sh
set -eu
mkdir -p dist
cat src/core.js src/index.js > dist/index.js
cp src/panel.js src/panel.css src/manifest.json dist/
node --check dist/index.js
node --check dist/panel.js
tar --format=ustar -cf "${OUTPUT:-better-custom-order.jpl}" -C dist manifest.json index.js panel.js panel.css
