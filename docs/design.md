# Decoy: design

**One line:** Decoy installs each package update on its own computer before it reaches yours, and tells you what the new version does that the old one didn't.

**Headline on the page:** Let someone else install it first.

**The daily problem:** `npm` 12 blocks install scripts and asks you to approve them. Coding agents install packages all day. Either way somebody says "looks reasonable, approve" without knowing what the package does.

**Who it's for:** anyone with a `package.json`, most of all people who build with AI agents.

## What it is
A stand-in developer with its own computer: a home folder, a project, and ten sets of keys, all fake and new for every run. It installs what you are about to install, where nothing can get out, and writes down what happened. It remembers every version it has tried. So when an update arrives it can say "1.4.3 does something 1.4.2 never did", and stay quiet when nothing changed.

## The three ways in
1. **See one get caught.** One button. A staged update steals two fake keys and is stopped. Live, about five seconds.
2. **Check my project.** A public GitHub repo, or a dropped `package.json` and lockfile. Decoy tries each waiting update and each unapproved install script, and ends with one command to paste.
3. **Every day.** A hook for Claude Code asks Decoy before an install. A morning run over your own repo opens an issue only when an update behaves differently.

## Rules that make it trustworthy
- **Rules decide, the model explains.** `home/rules.js` gives the same answer for the same evidence. The model picks one extra try, puts the verdict in plain words and answers questions. It cannot change the level.
- **Never "safe".** Decoy says what happened in these runs, nothing more.
- **Never accuse without proof.** "Sends your npm token" appears only when that exact token was found in the outgoing data. Real packages are described by what they did, with the evidence one click away.
- **The staged package is labelled as staged**, everywhere it appears.

## Two Sprites
| Sprite | Holds | May do |
|---|---|---|
| `decoy` | the agent: page, memory, rules, connectors (GitHub, model) | use the bench on `casey`, roll `casey` back |
| `casey` | the fake developer's computer | fetch from the npm registry, nothing else |

One run on `casey`:
1. **Fetch.** npm unpacks the package. No package code runs while the registry can be reached.
2. **Plant.** Ten fresh fake keys.
3. **Seal.** A new network where every address on earth leads back to a trap. The trap answers, unlocks HTTPS with its own certificate, and records what was sent. Nothing is passed on.
4. **Act.** Run the install scripts, import the package, run its command. The tracer runs as root and the package as an ordinary user, so it can't touch the evidence.
5. **Roll back** to the clean checkpoint.

## Words for the three answers
`stop` **Don't take it** · `ask` **Look first** · `quiet` **Nothing new**

## Limits we state openly
Blocked downloads mean we never see what a downloaded program does. A package can behave one day and not the next. Reading an environment variable leaves no trace unless it is sent. Linux only.

## Not building
Accounts, Python packages, automatic merging, a score out of 100.
