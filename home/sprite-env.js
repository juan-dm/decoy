import { execFile } from 'node:child_process';

const SPRITE_ENV = '/.sprite/bin/sprite-env';

/** Runs Fly's own command inside a Sprite. Arguments only, never a shell. */
export const spriteEnv = (args, timeoutMs = 30_000) =>
  new Promise((resolve, reject) => {
    execFile(SPRITE_ENV, args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`sprite-env ${args[0]} failed: ${(stderr || stdout || err.message).slice(-300)}`));
      else resolve(stdout);
    });
  });
