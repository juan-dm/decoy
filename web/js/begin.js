// Starts a check or a project and moves to its page.
import { startCheck, startProject } from './api.js';
/** Checks started from this tab are played from the beginning, even when the answer is already known. */
export const fresh = new Set();
export async function beginCheck(body) { const { id } = await startCheck(body); fresh.add(id); location.hash = `#/check/${encodeURIComponent(id)}`; return id; }
export async function beginProject(body) { const { id } = await startProject(body); location.hash = `#/project/${encodeURIComponent(id)}`; return id; }
/** Runs `work` with the button showing it is busy. Returns the error sentence, if any. */
export async function busy(button, work) {
  if (button.getAttribute('aria-busy') === 'true') return null;
  button.setAttribute('aria-busy', 'true');
  try { await work(); return null; } catch (error) { return error.message; } finally { button.removeAttribute('aria-busy'); }
}
