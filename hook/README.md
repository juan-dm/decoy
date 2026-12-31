# Decoy hook for Claude Code

Before Claude Code installs an npm package, this asks a Decoy server what that
package did when it was installed on a stand-in computer. One file, no
dependencies, Node 20 or later: read `decoy.mjs` before you use it.

| Decoy says | What happens |
|---|---|
| Don't take it | The command is denied. Claude sees why, and what to run instead if there is something. |
| Look first | Claude Code asks you, with the reasons. |
| Nothing new | Your usual permission rules apply. Claude gets one line of context. |
| No answer, or still trying | Your usual permission rules apply. You are told it was not checked. |

It reads `npm install/i/add/exec`, `npx`, `pnpm add/dlx`, `yarn add/dlx`,
`bun add/x` and `bunx`.

## Set up

1. Download it from your Decoy (`curl -fsSO https://YOUR-DECOY-ADDRESS/decoy.mjs`)
   or from this folder, and keep it somewhere that stays put.
2. Run `node decoy.mjs setup --url https://YOUR-DECOY-ADDRESS` and add the block
   it prints to your settings file. It does not edit any file itself.

Try one by hand: `node decoy.mjs try lodash@4.17.21`
(exit code 0 nothing new, 1 look first, 2 don't take it, 3 not checked).

## What is sent

For each package: its name, the version asked for, and the version in your
`package-lock.json`. Nothing else: no command text, paths or file contents.
The names of private packages are sent too. The server also sees your IP address.

## Remove

Delete the `PreToolUse` entry you added from the settings file, then delete
`decoy.mjs`.

## Limits

- "Nothing new" describes what happened in Decoy's runs. A package can behave
  differently another day or on your computer.
- It never stops work when it cannot answer. Watch for "not checked".
- A bare `npm install` or `npm ci` is not checked, and neither are dependencies
  you do not name, `npm update`, or `npm create`.
- Paths, URLs, git, aliases, variables and other registries given in the command
  are not checked. A registry set in `.npmrc` is not noticed: Decoy tries the
  public package of that name.
- At most 5 packages per command.
- `npx` of a tool already in `node_modules` is not checked, and nothing is said.
- Installs through `xargs`, or in a heredoc fed to a shell, are not seen.
- It reads the command as text. A script file, an unusual wrapper or a package
  manager flag it does not know can hide an install or confuse it. It is a
  second look, not a barrier against someone trying to get around it.
- Suggested commands are always `npm`, even if you use pnpm, yarn or bun.
