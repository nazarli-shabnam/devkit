import * as path from 'path';
import * as fs from 'fs-extra';
import { ensureGitignoreEntry, hasGitignoreEntry } from '../../src/utils/gitignore';

describe('gitignore helper', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = path.join(require('os').tmpdir(), `devkit-gitignore-${Date.now()}-${Math.floor(performance.now())}`);
    await fs.ensureDir(tempDir);
  });

  afterEach(async () => {
    await fs.remove(tempDir).catch(() => {});
  });

  it('detects existing entries while ignoring comments and negations', () => {
    expect(hasGitignoreEntry('node_modules\n.env\n', '.env')).toBe(true);
    expect(hasGitignoreEntry('/.env\n', '.env')).toBe(true);
    expect(hasGitignoreEntry('.devkit\n', '.devkit/')).toBe(true);
    expect(hasGitignoreEntry('# .env\n!.env\n.env.local\n', '.env')).toBe(false);
  });

  it('creates .gitignore when missing and appends without duplicates when present', async () => {
    expect(await ensureGitignoreEntry(tempDir, '.env')).toBe(true);
    const gitignore = path.join(tempDir, '.gitignore');
    expect(await fs.readFile(gitignore, 'utf-8')).toBe('.env\n');

    expect(await ensureGitignoreEntry(tempDir, '.env')).toBe(false);
    expect(await fs.readFile(gitignore, 'utf-8')).toBe('.env\n');
  });

  it('appends with a leading newline when existing content lacks a trailing newline', async () => {
    const gitignore = path.join(tempDir, '.gitignore');
    await fs.writeFile(gitignore, 'node_modules');

    expect(await ensureGitignoreEntry(tempDir, '.env')).toBe(true);
    expect(await fs.readFile(gitignore, 'utf-8')).toBe('node_modules\n.env\n');

    expect(await ensureGitignoreEntry(tempDir, '.devkit/')).toBe(true);
    expect(await fs.readFile(gitignore, 'utf-8')).toBe('node_modules\n.env\n.devkit/\n');
  });
});
