import { execFileSync } from 'child_process';
import * as fs from 'fs-extra';
import * as os from 'os';
import * as path from 'path';

const cli = path.resolve(__dirname, '../../dist/cli/index.js');

function run(cwd: string, ...args: string[]): string {
  return execFileSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
}

describe('shell completion', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'envkit-complete-'));
  });
  afterEach(() => fs.removeSync(root));

  it.each([
    ['bash', 'complete -F'],
    ['zsh', 'compdef'],
    ['powershell', 'Register-ArgumentCompleter'],
  ])('prints a %s script without writing files', (shell, registration) => {
    const script = run(root, '--verbose', 'completion', shell);
    expect(script).toContain(registration);
    expect(script).not.toContain('[DEBUG]');
    expect(fs.readdirSync(root)).toEqual([]);
  });

  it('suggests commands and flags for the current context', () => {
    expect(run(root, '__complete', '--')).toContain('snapshot');
    expect(run(root, '__complete', '--', 'share')).toContain('import');
    expect(run(root, '__complete', '--', 'setup')).toContain('--skip-db');
    expect(run(root, '__complete', '--', 'setup')).not.toContain('--strict');
  });

  it('looks up safe snapshot names from a nested directory only for restore and delete', () => {
    fs.writeFileSync(path.join(root, '.dev-env.yml'), 'name: example');
    const cwd = path.join(root, 'sub');
    fs.mkdirSync(cwd);
    for (const name of ['my-backup', '$(whoami)']) {
      fs.outputFileSync(path.join(root, '.devkit/snapshots', name, 'dev-env.yml'), 'name: example');
      fs.outputJsonSync(path.join(root, '.devkit/snapshots', name, 'metadata.json'), {
        name, createdAt: '2026-01-01',
      });
    }
    const complete = (...words: string[]) => run(cwd, '__complete', '--', '-q', 'snapshot', ...words);
    expect(complete('restore', '--yes')).toContain('my-backup');
    const deletion = complete('delete');
    expect(deletion).toContain('my-backup');
    expect(deletion).not.toContain('whoami');
    expect(complete('create')).not.toContain('my-backup');
    expect(complete('restore', 'my-backup')).not.toContain('my-backup');
  });

  it('uses the directory name and treats words after -- as positional', () => {
    const dir = path.join(root, '.devkit/snapshots/actual');
    fs.outputFileSync(path.join(dir, 'dev-env.yml'), 'name: example');
    fs.outputJsonSync(path.join(dir, 'metadata.json'), { name: 'other', createdAt: '2026-01-01' });
    fs.ensureDirSync(path.join(root, '.devkit/snapshots/empty'));
    const complete = (...words: string[]) => run(root, '__complete', '--', 'snapshot', ...words).trim();
    expect(complete('restore', '--')).toBe('actual');
    expect(complete('delete', '--')).toBe('actual');
    expect(complete('restore', '--', '--yes')).toBe('');
  });

  it('keeps static flags available when snapshot storage cannot be listed', () => {
    fs.outputFileSync(path.join(root, '.devkit/snapshots'), 'not a directory');
    expect(run(root, '__complete', '--', 'snapshot', 'restore')).toContain('--yes');
  });
});
