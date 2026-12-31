#!/bin/bash
# Runs once inside the "casey" Sprite, while it still has the internet. Safe to run again.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
NODE_HOME=/opt/node24
missing=(); for c in strace openssl ip unshare setpriv prlimit; do command -v "$c" >/dev/null || missing+=("$c"); done
if [ ${#missing[@]} -gt 0 ]; then sudo apt-get update -q >/dev/null; sudo apt-get install -yq --no-install-recommends strace openssl ca-certificates iproute2 util-linux >/dev/null; fi
if ! "$NODE_HOME/bin/node" -e 'process.exit(require("node:zlib").zstdDecompressSync ? 0 : 1)' 2>/dev/null; then
  case "$(uname -m)" in x86_64) arch=x64 ;; aarch64 | arm64) arch=arm64 ;; *) echo "No Node for $(uname -m)" >&2; exit 1 ;; esac
  from=https://nodejs.org/dist/latest-v24.x; tmp="$(mktemp -d)"; cd "$tmp"
  curl -fsSL "$from/SHASUMS256.txt" | grep " node-v24[0-9.]*-linux-$arch.tar.gz\$" > sum
  curl -fsSL -O "$from/$(awk '{print $2}' sum)"; sha256sum -c sum >&2
  sudo mkdir -p "$NODE_HOME"; sudo tar -xzf node-v24*.tar.gz -C "$NODE_HOME" --strip-components=1
fi
[ "$("$NODE_HOME/bin/node" -p 'require("/opt/node24/lib/node_modules/npm/package.json").version.split(".")[0]')" = 12 ] ||
  sudo env PATH="$NODE_HOME/bin:$PATH" npm install -g --silent npm@12
id casey >/dev/null 2>&1 || sudo useradd -m -s /bin/bash casey
sudo -l -U casey 2>/dev/null | grep -q 'may run' && { echo "casey must not be able to use sudo" >&2; exit 1; }
sudo mkdir -p /etc/decoy /var/decoy; sudo chmod 700 /etc/decoy; sudo chmod 711 /var/decoy
echo "ready: $(uname -r), node $("$NODE_HOME/bin/node" -v), npm $(PATH="$NODE_HOME/bin:$PATH" npm -v)"
