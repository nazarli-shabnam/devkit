import { spawnSync } from 'child_process';
import * as fs from 'fs-extra';
import * as os from 'os';
import * as path from 'path';

const cli = path.resolve(__dirname, '../../dist/cli/index.js');

it('checks a shared export without writing files or revealing values', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'envkit-check-'));
  const source = path.join(cwd, '.dev-env.yml');
  const shared = path.join(cwd, 'dev-env.shared.yml');
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, 'share', 'export', ...args], { cwd, encoding: 'utf8' });
  try {
    fs.writeFileSync(source, 'name: original\nenv:\n  TOKEN: ${UNSET_TEST_TOKEN}\n');
    expect(run('--check').status).toBe(1);
    expect(fs.existsSync(shared)).toBe(false);
    expect(run().status).toBe(0);
    const original = fs.readFileSync(shared, 'utf8');
    expect(run('--check').status).toBe(0);
    fs.writeFileSync(shared, '# team comment\n' + original);
    expect(run('--check').status).toBe(0);
    fs.writeFileSync(shared, original + 'private-key: private-value\n');
    const extra = run('--check');
    expect(extra.status).toBe(1);
    expect(extra.stdout + extra.stderr).not.toContain('private');
    fs.writeFileSync(shared, original);

    fs.writeFileSync(source, 'name: changed\n');
    const stale = run('--check', '--force');
    expect(stale.status).toBe(1);
    expect(stale.stderr).toMatch(/env.*name/);
    expect(stale.stdout + stale.stderr).not.toMatch(/original|changed|UNSET_TEST_TOKEN/);
    expect(fs.readFileSync(shared, 'utf8')).toBe(original);

    fs.writeFileSync(shared, 'name: [private-value');
    const invalid = run('--check');
    expect(invalid.status).toBe(1);
    expect(invalid.stdout + invalid.stderr).not.toContain('private-value');
  } finally {
    fs.removeSync(cwd);
  }
});
