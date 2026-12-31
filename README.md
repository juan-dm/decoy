# Decoy

**Let someone else install it first.**

**[Try it live](https://decoy-car3i.sprites.app)**, and press "Watch one get caught".

Decoy is an agent with its own computer. Before an npm package update reaches your machine, Decoy installs it on a stand-in developer's computer full of fake keys, watches what it does, and tells you what the new version does that the old one didn't.

`npm` 12 blocks install scripts and asks you to approve them. Coding agents install packages all day. Either way, someone clicks "approve" without knowing what the package does. Decoy gives you an answer first:

| | |
|---|---|
| **Don't take it** | It sent one of the fake keys out, or changed something so its code would run again later. |
| **Look first** | It does something the version you have didn't do. Here is what, with the recording. |
| **Nothing new** | It behaved like the version you have. |

Every answer ends with the exact command to run.

## Three ways to use it

- **On the page:** type a package, or give it your `package.json` and lockfile, or a public GitHub repo. It tries every waiting update and every install script you haven't approved.
- **In Claude Code:** [one file](hook/README.md) that asks Decoy before Claude installs a package.
- **Every morning:** it checks your own repo and opens a GitHub issue only when an update behaves differently.

## What happens in one run

1. **Fetch.** npm unpacks the package with scripts turned off. No package code runs while the npm registry can be reached.
2. **Plant.** Ten fake keys, new for every run: npm, GitHub, AWS, SSH, a browser login, a wallet and so on.
3. **Seal.** The package gets a network where every address leads to a trap. The trap answers, opens HTTPS with its own certificate, and records what was sent. Nothing is passed on. A kernel filter closes the machine's direct line to its host, which a separate network doesn't cover.
4. **Act.** Decoy runs the install scripts, imports the package and runs its command. The recorder runs as another user, so the package can't touch the evidence.
5. **Roll back.** The whole computer returns to a clean checkpoint.

Fixed rules decide the answer, so the same recording always gives the same result. If you connect a model, it can ask for one more try (posing as a build server), puts a warning in plain words and takes questions. It can't change the answer or cancel a try the rules ask for, and without one the same facts are written out in plain sentences. See [`home/rules.js`](home/rules.js) and [`home/facts.js`](home/facts.js).

## How it uses Sprites

| Sprite | What it is | What it may do |
|---|---|---|
| `decoy` | The agent: page, memory, rules, connectors | Use one service on `casey`, and roll `casey` back |
| `casey` | The stand-in developer's computer | Reach the npm registry, nothing else |

- **Checkpoints:** `casey` is restored after every run, so one package can't leave anything for the next.
- **Network policy:** after setup, `casey` can reach `registry.npmjs.org` and nothing more.
- **Service grants:** `casey` has no public door. `decoy` may do two things to it, and they are listed above.
- **Connectors:** `decoy` calls outside services only through Fly's gateway (`http://sprite.internal/v1/gateway/<provider>/<connection>`), so no key is in this code or on either Sprite. `casey` may use none of them. Each one is optional, and a check never fails because of one. Only the wording waits for the model, five seconds at most.

  | Connector | What Decoy does with it |
  |---|---|
  | GitHub (Custom API, one repository) | Reads the package files each morning, and opens an issue when an update needs a look |
  | Box | Files a report and the full recording of each public check, and a report every morning. A repeat becomes a new version of the same file ([`box.js`](home/box.js)) |
  | Pinecone | Remembers what each package did as numbers, to answer "does anything else do this?" ([`memory.js`](home/memory.js), [`traits.js`](home/traits.js)) |
  | Cloudflare Workers AI | Puts a warning into plain words and answers questions about a check ([`brain/`](home/brain)) |

  What the hook or a project asks about never goes to Box or Pinecone. Reports that can't be delivered wait in the store and are tried again. The words for those answers do come from the model.
- **Automations:** the morning run wakes the Sprite, does its work, and lets it sleep.
- **Sleep and disk:** it remembers every version it has tried, and sleeps while nobody asks.
- **Spend limits:** each Sprite has a small monthly cap, set before anything runs on it.

## Run your own

You need the `fly` command line tool, logged in, and Node 24.

```sh
ops/deploy.sh YOUR-ORG
```

It makes both Sprites, caps their spending, attacks `casey` with a set of hostile packages and stops if any of them gets out, then runs a real check. The page stays private until you open it. Box and Pinecone are found by themselves once you connect them in the Fly dashboard for the label `decoy`. The model needs `CLOUDFLARE_ACCOUNT_ID` as well. For the morning run, add a GitHub connector allowed for the label `decoy`, then run it again with `OWNER_PROJECTS=you/repo GITHUB_BASE_URL=<the connector's address>`.

To work on it without Fly, `ops/vm.sh` runs the bench in a local Linux virtual machine. Don't run the bench on your own computer directly: its job is to run code nobody has checked.

```sh
npm test            # rules, page server, hook
ops/vm.sh test      # the escape attempts, inside the virtual machine
```

There are no npm dependencies. Every key you see in `samples/` and `web/data/` is one of Decoy's fakes, marked `FAKE_`.

## What it can't tell you

- It describes what happened in these runs. A package can behave differently another day, or notice that it is being watched.
- Downloads are blocked, so it never sees what a downloaded program would do. It tells you that the package tried.
- Reading an environment variable leaves no trace unless the value is sent somewhere.
- It is not a perfect witness. When it couldn't follow everything, it says so instead of calling the package quiet.
- It runs Linux. Code that only runs on a Mac or Windows is not seen.

The update that gets caught in the demo, `tiny-invoice`, was made for this project and is labelled as staged wherever it appears. It isn't on npm, and the address it sends keys to doesn't exist.

## Licence

MIT
