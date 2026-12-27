#!/bin/sh
# GitHub runs dist/, not src/, so fails when dist/ is not what src/ builds.
set -e
fresh=node_modules/.cache/ci-trust-dist
rm -rf "$fresh"
pnpm exec rolldown -c -o "$fresh/action.js" --logLevel silent
diff -r "$fresh" dist || { echo "dist/ is out of date: run pnpm build and commit it."; exit 1; }
