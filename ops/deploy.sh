#!/bin/bash
# Puts Decoy on two Sprites. Safe to run again. Usage: ops/deploy.sh ORG
#   decoy  the agent: page, memory, rules, connectors
#          (they are found by themselves at http://sprite.internal/v1/gateway/<provider>/<connection>)
#   casey  the fake developer's computer, where packages are tried
# Order matters: spend limits come before anything runs, the attacks must fail before casey is trusted,
# and casey loses the internet before its clean checkpoint is made. Going public is a separate step (last line).
set -euo pipefail
ORG="${1:?usage: ops/deploy.sh ORG}"
cd "$(dirname "$0")/.."

LIMIT_USD=1.50       # per Sprite per month. Past $5 in all, Fly moves the account to a paid plan and bills the whole
                     # month to the saved card, so the two together stay well under it: $3, plus cents for storage.
DAILY_RUNS=200       # package runs a day, so one busy day can't use up the month
APP=/opt/decoy
NODE=/opt/node24/bin/node
KEY="$(openssl rand -hex 24)"   # new on every deploy, never written to disk here

say() { printf '\n== %s\n' "$*"; }
stop() { echo "STOPPED: $*" >&2; exit 1; }
on() { local name="$1"; shift; fly sprites exec -o "$ORG" -s "$name" --no-stdin --no-port-forward -- "$@"; }
into() { local name="$1"; shift; fly sprites exec -o "$ORG" -s "$name" --stdin --no-port-forward -- "$@"; }

sprite() { # name cpus ram
  fly sprites info -o "$ORG" "$1" >/dev/null 2>&1 ||
    fly sprites create -o "$ORG" "$1" --label "$1" --max-cpus "$2" --max-ram-gb "$3" --skip-console
  fly sprites spend-limit set -o "$ORG" "$1" "$LIMIT_USD" || stop "No spend limit on $1, so nothing will run on it."
  fly sprites spend-limit -o "$ORG" "$1" || stop "Can't read back the spend limit of $1."
}
push() { # name paths...: a new folder each time, then a link to it, so nothing is ever deleted
  local name="$1" to="/opt/decoy-$(date +%s)"; shift
  tar --no-xattrs -cf - "$@" | into "$name" sudo sh -c "mkdir -p $to && tar -xf - -C $to --no-same-owner && chmod -R a+rX $to && ln -sfn $to $APP"
}
service() { fly sprites services register -o "$ORG" "$1" "$2" -f -; }
grant() { # id service
  fly sprites grants get -o "$ORG" "$1" --service "$2" >/dev/null 2>&1 ||
    fly sprites grants create -o "$ORG" "$1" --service "$2" --source-label decoy --target-label casey
}

say "casey: create, cap the spend, set up while it has the internet"
sprite casey 2 2
into casey bash -s < ops/setup-casey.sh
push casey package.json bench home/facts.js home/rules.js tests/bench

if [ "${SKIP_ATTACKS:-}" != 1 ]; then
  say "casey: can a hostile package get out? (go or no-go)"
  attacks="$(on casey sudo "$NODE" --test "$APP/tests/bench/seal.vm.js" "$APP/tests/bench/tricks.vm.js" 2>&1)" && held=yes || held=no
  grep -E '✖|WARNING|^ℹ (tests|pass|fail)' <<<"$attacks" || true
  [ "$held" = yes ] && grep -q '^ℹ fail 0' <<<"$attacks" || { tail -60 <<<"$attacks" >&2; stop "An attack worked, or the sealed run doesn't work on this Sprite. Not going on."; }
fi

say "casey: the door, then only the npm registry"
printf '%s' "$KEY" | into casey sudo sh -c 'umask 077; cat > /etc/decoy/key'
service casey bench <<JSON
{"endpoint":{"port":9000,"protocol":"http"},"restart":"always",
 "process":{"argv":["sudo","-n","env","BENCH_HOST=0.0.0.0","BENCH_PORT=9000","BENCH_KEY_FILE=/etc/decoy/key","NODE_EXTRA_CA_CERTS=/.fly/run/egress/extra-ca.pem","$NODE","$APP/bench/server.js"]}}
JSON
echo '{"rules":[{"domain":"registry.npmjs.org","action":"allow","methods":["GET","HEAD"]}]}' | fly sprites network-policy set -o "$ORG" casey --file - --yes
on casey "$NODE" -e 'const t=()=>({signal:AbortSignal.timeout(8000)});(async()=>{const out=await fetch("https://example.com",t()).then(()=>true,()=>false);const npm=await fetch("https://registry.npmjs.org/chalk/latest",t()).then((r)=>r.ok,()=>false);console.log({reachesInternet:out,reachesNpm:npm});process.exit(!out&&npm?0:1)})()' || stop "casey's internet rules are not what they should be."
on casey sudo sh -c 'rm -rf /var/tmp/hostile-* /var/tmp/reads-* /var/decoy/run-*'   # left by the attacks
MADE="$(fly sprites checkpoint create -o "$ORG" -s casey --comment 'clean' --json)"
CHECKPOINT="$(node -e '
  const found = (v) => typeof v === "string" ? v : v && typeof v === "object" ? typeof v.checkpoint === "string" ? v.checkpoint : v.checkpoint?.id ?? v.checkpoint_id ?? v.id ?? found(v.checkpoint) : undefined;
  let value; try { value = JSON.parse(process.argv[1]); } catch { value = JSON.parse(process.argv[1].trim().split("\n").at(-1)); }
  const id = found(value); if (!id) process.exit(1); console.log(id);' "$MADE")" || stop "No checkpoint id in: $MADE"
echo "checkpoint $CHECKPOINT"

say "decoy may use casey's door and roll casey back. Nothing else."
grant decoy-uses-bench bench
grant decoy-rolls-casey-back sprite.restore

say "decoy: create, cap the spend, copy the app"
sprite decoy 1 1
into decoy bash -s < ops/setup-decoy.sh
push decoy --exclude=web/dev package.json home web hook bench
PUBLIC_URL="$(fly sprites url -o "$ORG" decoy | grep -Eo 'https://[A-Za-z0-9.-]+' | head -1 || true)"
printf 'BENCH_KEY=%s\nCLOUDFLARE_ACCOUNT_ID=%s\n' "$KEY" "${CLOUDFLARE_ACCOUNT_ID:-}" | into decoy sudo sh -c 'umask 077; mkdir -p /etc/decoy; cat > /etc/decoy/env; chown -R sprite /etc/decoy'
service decoy http <<JSON
{"endpoint":{"port":8080,"protocol":"http"},"restart":"always",
 "process":{"argv":["$NODE","--no-warnings","--env-file=/etc/decoy/env","$APP/home/server.js"],
  "env":{"HOST":"0.0.0.0","PORT":"8080","DATA_DIR":"/home/sprite/data","BENCH":"sprite","BENCH_URL":"http://bench--casey.sprite.internal",
   "DECOY_SPRITE":"casey","DECOY_CHECKPOINT":"$CHECKPOINT","OWNER_PROJECTS":"${OWNER_PROJECTS:-}","SHOW_PROJECTS":"${SHOW_PROJECTS:-}","DAILY_RUNS":"$DAILY_RUNS","GITHUB_BASE_URL":"${GITHUB_BASE_URL:-}",
   "PUBLIC_URL":"$PUBLIC_URL","MORNING_HOUR":"7","MORNING_TZ":"Europe/Madrid"}}}
JSON

say "One real check through both Sprites, with the time each part takes"
on decoy "$NODE" -e '
  const base = "http://127.0.0.1:8080", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  (async () => {
    for (let i = 0; i < 60 && !(await fetch(base + "/api/status").then((r) => r.ok, () => false)); i++) await sleep(500);
    for (const body of [{ name: "tiny-invoice", from: "1.4.2", to: "1.4.3" }, { name: "esbuild" }]) {
      const began = Date.now();
      const { id } = await (await fetch(base + "/api/checks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
      let view; do { await sleep(300); view = await (await fetch(base + "/api/checks/" + id)).json(); } while (!["done", "failed"].includes(view.state) && Date.now() - began < 120000);
      console.log(body.name, view.state, view.verdict?.level, view.verdict?.headline ?? view.error, ((Date.now() - began) / 1000).toFixed(1) + "s");
      if (view.state !== "done") process.exit(1);
    }
    console.log(await (await fetch(base + "/api/status")).json());
  })()' || stop "The check didn't go through. Look at: fly sprites services logs -o $ORG decoy http   and   ... casey bench"

say "Every morning at 07:00"
fly sprites automations create -o "$ORG" decoy morning --cron '0 7 * * *' --timezone Europe/Madrid --exec --after sleep_if_woken --timeout 15m -- "$NODE" --no-warnings --env-file=/etc/decoy/env "$APP/home/morning.js" || echo "WARNING: the morning run was not scheduled. Everything else works."

say "Done. Still private:"
fly sprites url -o "$ORG" decoy
echo "To open it to everyone: fly sprites config update -o $ORG decoy --url-auth public"
