import * as path from 'path';
import * as fs from 'fs-extra';

/**
 * Check whether `entry` is already listed (ignoring surrounding whitespace and leading/trailing
 * slashes) in `.gitignore` content. Comments and negated patterns are ignored.
 */
export function hasGitignoreEntry(content: string, entry: string): boolean {
  const target = entry.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  return content.split(/\r?\n/).some((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) return false;
    const normalized = line.replace(/^\/+/, '').replace(/\/+$/, '');
    return normalized === target;
  });
}

/**
 * Append `entry` to `<dir>/.gitignore` if not already present (creates `.gitignore` if missing).
 * Append-only: existing lines are never rewritten. Returns true if the file was modified.
 */
export async function ensureGitignoreEntry(dir: string, entry: string): Promise<boolean> {
  const gitignorePath = path.join(dir, '.gitignore');
  const exists = await fs.pathExists(gitignorePath);
  const existing = exists ? await fs.readFile(gitignorePath, 'utf-8') : '';
  if (exists && hasGitignoreEntry(existing, entry)) {
    return false;
  }
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const prefix = existing.length === 0 || existing.endsWith('\n') ? '' : eol;
  await fs.appendFile(gitignorePath, `${prefix}${entry}${eol}`, 'utf-8');
  return true;
}
