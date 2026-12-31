#!/bin/bash
# sealed.sh DIR NODE COMMAND... : new network, process and mount space. Needs root.
# Inside it there is no way out: the only interface is loopback, and every address is routed to it.
set -eu
HERE="$(dirname "$(readlink -f "$0")")"
exec unshare --net --pid --mount --ipc --uts --fork --kill-child --mount-proc bash -c '
  set -eu
  HERE="$1"; DIR="$2"; NODE="$3"; shift 3
  ip link set lo up
  ip route add local 0.0.0.0/0 dev lo
  ip -6 route add local ::/0 dev lo 2>/dev/null || true
  # Local sockets work without a network, so the doors to the host and its tools are covered up too.
  DNS="$(readlink -f /etc/resolv.conf)"
  for d in /run /.sprite /.fly; do [ -d "$d" ] && mount -t tmpfs -o mode=755,size=1m,nosuid,nodev tmpfs "$d"; done
  mkdir -p "$(dirname "$DNS")"; [ -e "$DNS" ] || : > "$DNS"
  echo "nameserver 127.0.0.1" > "$DIR/resolv.conf"
  mount --bind "$DIR/resolv.conf" "$DNS"
  mount --bind "$DIR/../home" /home/casey
  # Its own empty temp folders, so nothing can be left behind for the next run to trip over.
  for t in /tmp /var/tmp /dev/shm; do mount -t tmpfs -o mode=1777,size=256m,nosuid,nodev tmpfs "$t"; done
  hostname casey-laptop
  "$NODE" "$HERE/trap.js" "$DIR" &
  TRAP=$!
  for i in $(seq 200); do [ -e "$DIR/ready" ] && break; sleep 0.02; done
  [ -e "$DIR/ready" ] || { echo "the trap did not start" >&2; exit 90; }
  code=0; "$@" || code=$?
  # Lets the trap write down what was still on its way. If it is gone, what it saw can not be trusted.
  kill -TERM "$TRAP" && wait "$TRAP" || code=91
  exit $code
' sealed "$HERE" "$@"
