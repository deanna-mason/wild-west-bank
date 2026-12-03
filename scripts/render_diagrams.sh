#!/usr/bin/env bash
# render_diagrams.sh — Render every .mmd in docs/diagrams/ to a PNG
# using mermaid-cli via npx (no global install needed).

set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)/docs/diagrams"

for src in "$DIR"/*.mmd; do
  out="${src%.mmd}.png"
  echo "Rendering $(basename "$src") -> $(basename "$out")"
  npx -y @mermaid-js/mermaid-cli -i "$src" -o "$out" -b white -s 2
done

echo "Done."
