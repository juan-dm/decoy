#!/bin/bash
# Runs once inside the "decoy" Sprite. Installs the Node it was tested with. Safe to run again.
set -euo pipefail
NODE_HOME=/opt/node24
"$NODE_HOME/bin/node" -e 'require("node:sqlite")' 2>/dev/null && { echo "node $("$NODE_HOME/bin/node" -v)"; exit 0; }
case "$(uname -m)" in x86_64) arch=x64 ;; aarch64 | arm64) arch=arm64 ;; *) echo "No Node for $(uname -m)" >&2; exit 1 ;; esac
from=https://nodejs.org/dist/latest-v24.x; tmp="$(mktemp -d)"; cd "$tmp"
curl -fsSL "$from/SHASUMS256.txt" | grep " node-v24[0-9.]*-linux-$arch.tar.gz\$" > sum
curl -fsSL -O "$from/$(awk '{print $2}' sum)"; sha256sum -c sum >&2
sudo mkdir -p "$NODE_HOME"; sudo tar -xzf node-v24*.tar.gz -C "$NODE_HOME" --strip-components=1
echo "node $("$NODE_HOME/bin/node" -v)"
