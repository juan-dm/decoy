# Contract

Node 24, ES modules, **zero npm dependencies**, no build step, plain JavaScript. Small files with one job. Comments only where the reason isn't obvious. Everything lives in `decoy/` and nothing may import from outside it.

| Path | Owner |
|---|---|
| `bench/`, `home/facts.js`, `home/rules.js`, `ops/`, `docs/`, `samples/`, `tests/bench/`, `tests/rules/` | LEAD (done, don't edit) |
| `home/` (the rest), `tests/home/`, `morning.js` | HOME |
| `web/` | WEB |
| `hook/`, `tests/hook/` | HOOK |

Everything that came out of a package (names, descriptions, commands, output, previews, paths, host names) is **hostile text**. Show it with `textContent`, fence it in prompts, never put it in HTML, a shell or a URL without encoding.

## Bench (on `casey`, port 9000, header `X-Bench-Key`)
- `GET /ping` → `{ok, boot, busy}`
- `POST /run` `{name, version?, ci?}` → NDJSON, one run at a time (409 when busy):
  `{type:"fetched", name, version, description, packages, ms}` · `{type:"planted", baits:[{id,label,path}]}` · `{type:"event", act:"install"|"load"|"use", t, kind, ...}` · `{type:"done", ms, acts, scripts}` · `{type:"failed", missing, why}`
- Staged versions: `tiny-invoice` `1.4.2` (fine) and `1.4.3` (the thief).
- A `bait` event may carry `how`: `link`, `move` or `hidden` (seen only by comparing files before and after). A `send` may carry `part` (only some of it was read) or `issuer` (a key shown to the site that issued it). A `send` or `connect` may carry `veiled` (part of the address, headers or packet can't be read).
- Event kinds: `script` `exec` `bait` `look` `startup` `damage` `write` `files` `send` `lookup` `connect` `refused` `end` `cut`. Real examples: `samples/*.ndjson`.
- Local test bench: `http://127.0.0.1:19000`, key `local-dev-key`.

## Home HTTP API (port 8080)
Serves `web/` at `/`. JSON elsewhere. Errors are `{error:"plain sentence"}`.

- `GET /api/status` → `{bench:"ready"|"busy"|"down", brain:"model"|"rules", uses:["model"|"box"|"pinecone"], tried, versions, sample:{name,from,to}}` (`tried` = packages remembered, `versions` = runs remembered)
- `POST /api/checks` `{name, to?, from?}` → 202 `{id}`. `to` defaults to latest. Versions may be a range or a tag; home resolves them.
- `GET /api/checks/:id` → **CheckView**. Poll every 400 ms until `state` is `done` or `failed`, then stop.
- `POST /api/checks/:id/ask` `{text}` → `{reply, by:"model"|"rules"}`
- `GET /api/checks/:id/others` → `{others:null|[{id,name,version,text}], filed:null|"date"}`. Asked once, after the answer. `others` is null when there is nothing to compare or Pinecone isn't connected, and `[]` when nothing was found
- `POST /api/projects` `{repo:"owner/name"}` or `{package, lock?}` (file texts) or `{sample:true}` → 202 `{id}`
- `GET /api/projects/:id` → **ProjectView**, same polling
- `GET /api/recent` → `{checks:[{id,name,from,to,level,headline,reason,at}]}` newest first, 30 at most, one per name and versions. Only names typed on the start page: never the hook's, a project's or the morning's
- `GET /api/mornings` → `{mornings:[{at, project, tried, changed:[{name,from,to,level,headline,checkId}]}], next}`
  A private repository's mornings are kept but never listed here. `project` is empty unless `SHOW_PROJECTS=1`.
- `POST /api/mornings` with header `x-morning-key` → starts the morning run and answers when it is over. Used by the daily automation only.
- `GET /api/verdict?name=&to=&from=` → for the hook. Waits up to 50 s. `{level, headline, reasons:[text], commands, url, name, from, to, staged?}` or 202 `{waiting:true, url}`

```js
CheckView = { id, name, staged, state:"waiting"|"running"|"done"|"failed", ahead, error?,
  from: "1.4.2"|null, to: "1.4.3",
  runs: { from?:RunView, to?:RunView, extra?:RunView },   // appear as they start
  extraWhy?: "one sentence on why it tried again",
  verdict: null | { level:"stop"|"ask"|"quiet", headline, reasons:[Fact], changes:[{sign:"+"|"-"}&Fact], same:[Fact],
                    commands:[{label, line}], note, said:null|"two or three sentences", saidBy:"model"|"rules" } }
Fact = { text, level:"info"|"ask"|"stop", act, at:[event index in runs.to, or runs.extra when run is set], run?, pkg? }
RunView = { name, version, description, packages, as?:"ci", state:"fetching"|"running"|"done"|"failed", cached, ms,
  baits:[{id,label,path}], events:[Event] }
ProjectView = { id, title, state, error?, packages, done, total, skipped,
  items:[{ name, from:null|"0.25.1", to, why:"update"|"script", checkId, state, level?, headline?, reason? }],  // worst first once done
  commands:[{label, line}] }
```
`samples/checks.json` holds real CheckViews, keyed by id: `update` is the staged one.

- `GET /decoy.mjs` → the hook, with this Decoy's own address filled in when `PUBLIC_URL` is set.

When the rules or the model call for a try as a build server and it can't be made, the check says so, is `ask` at least, and isn't reused.

A `-` change points into `runs.from`; everything else points into `runs.to`, or `runs.extra` when `run` is set.

Colours on the page follow the rules: red only for what makes a `stop`, amber for an opened key, blue for the rest.

## Home internals
- `bench.js` runs a job on the bench, streams events, rolls the Sprite back afterwards when `BENCH=sprite`.
- `runs.js` one queue, one run at a time, remembers finished runs by `name@version` and `ci` in SQLite. A remembered run is reused, never repeated. Failed runs are not remembered. The staged package is the exception: it is run again once the last run is three minutes old, so visitors see a real run. If the bench can't do it, the last run is shown and marked `cached`.
- `checks.js` resolves versions, gets both runs, may ask for one extra run as a build server (`ci`), calls `judge()` from `rules.js`, then asks the brain for `said`.
- `registry.js` npm metadata over HTTPS, cached for 10 minutes. Uses the `semver` that ships inside npm, found next to the running Node.
- `projects.js` reads `package.json` and `package-lock.json`. Items: packages in the lock with `hasInstallScript` that `allowScripts` doesn't cover (`why:"script"`), then direct dependencies whose newest version in range is newer than the locked one (`why:"update"`). At most 12, the rest counted in `skipped`. Its commands are one `npm install a@x b@y` for what is fine to take and one `npm approve-scripts ...` for scripts that stayed quiet. Items at `ask` or `stop` are left out of both.
- Strangers' repos are read from `raw.githubusercontent.com` with **no login**. The GitHub connector is used only for `OWNER_PROJECTS`, in the morning run. Mixing these up would let a visitor read the owner's private files.
- `brain/` model through the connector: `choose` (extra try or not), `explain`, `answer`. Every call has a plain fallback written from the facts. A reply that says a package is safe, trusted or harmless is thrown away.
- `after.js` files public checks in Box (`box.js`) and remembers them in Pinecone (`memory.js`) once the answer is out, one at a time. What is left to do is a table in the store, so it survives restarts; a failure is tried again after 1, 2, 4... minutes. Unlisted checks never go to either, not even as a search.
- `traits.js` turns a run into 256 numbers by fixed rules. Pinecone only suggests names; what the page says about them comes from our own list and recordings, in fixed words, because a package picks its own file and host names.
- `morning.js` checks `OWNER_PROJECTS`, stores the result, and opens or updates one GitHub issue only if an item is `ask` or `stop` because of something new.

## Limits
| What | Limit |
|---|---|
| New runs, everyone together | 400 a day (`DAILY_RUNS`; `ops/deploy.sh` sets 200). A fifth, 40 at most, is kept for the morning and for second tries |
| New runs per visitor | 60 a day (`RUNS_PER_VISITOR`) |
| Runs of the staged example | 120 a day (`DAILY_DEMOS`), at most one new pair every 3 minutes; otherwise the last recording |
| Checks per visitor | 30 an hour |
| Projects per visitor | 6 an hour |
| Waiting line | 40 runs, then a friendly 503 |
| Model calls | 1,000 a day (`MODEL_DAILY_CALLS`). A short one costs about 3 of the 10,000 units Workers AI gives away each day |
| Questions per visitor | 25 an hour |
| Reports to Box | 100 a day (`DAILY_REPORTS`) |
| Searches in Pinecone | 2,000 a day (`DAILY_SEARCHES`), 200 an hour per visitor |
| Body size | 8 KB, projects 3 MB |
| Package names | `NAME` and `VERSION` from `bench/run.js`, 214 characters |
