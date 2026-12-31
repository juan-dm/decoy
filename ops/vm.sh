#!/bin/bash
# Development only. Puts the bench in the local test VM and starts it there; `ops/vm.sh test` runs the attacks instead.
set -eu
cd "$(dirname "$0")/.."
export LIMA_HOME=~/.decoy-vm/home; LC=~/.decoy-vm/bin-src/bin/limactl
if [ "${1:-}" = test ]; then
  # Its own folder, so a bench that is in use keeps running.
  tar --no-xattrs -cf - package.json bench home/facts.js home/rules.js tests/bench | $LC shell --workdir / decoy sudo sh -c 'mkdir -p /opt/decoy-test && tar -xf - -C /opt/decoy-test --no-same-owner && chmod -R a+rX /opt/decoy-test && cd /opt/decoy-test && node --test tests/bench/seal.vm.js tests/bench/tricks.vm.js'
  exit
fi
# A Sprite is rolled back after every run. This VM isn't, so finished runs pile up until they are cleared here.
$LC shell --workdir / decoy sudo find /var/decoy -mindepth 1 -maxdepth 1 -name 'run-*' -mmin +3 -exec rm -r {} +
[ "${1:-}" = clean ] && exit
tar --no-xattrs -cf - package.json bench | $LC shell --workdir / decoy sudo sh -c 'id casey >/dev/null 2>&1 || useradd -m -s /bin/bash casey; mkdir -p /opt/decoy && tar -xf - -C /opt/decoy --no-same-owner && chmod -R a+rX /opt/decoy; systemctl stop decoy-bench 2>/dev/null || true; systemctl reset-failed decoy-bench 2>/dev/null || true; systemd-run -q --unit decoy-bench --setenv=BENCH_KEY=local-dev-key /usr/local/bin/node /opt/decoy/bench/server.js'
for i in $(seq 40); do curl -s -m 2 -H 'x-bench-key: local-dev-key' http://127.0.0.1:19000/ping && break; sleep 0.25; done; echo
