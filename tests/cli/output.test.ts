import { spawn, spawnSync } from 'child_process';
import * as fs from 'fs-extra';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';

const cli = path.resolve(__dirname, '../../dist/cli/index.js');
const config = [
  'name: output-test',
  'dependencies:',
  '  - type: npm',
  '    path: .',
  '    command: npm ci',
  'databases:',
  '  - type: redis',
  '    port: 6379',
  'docker:',
  '  enabled: true',
].join('\n');

describe('CLI output streams', () => {
  let cwd: string;
  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'envkit-output-'));
    fs.writeFileSync(path.join(cwd, '.dev-env.yml'), config);
  });
  afterEach(() => fs.removeSync(cwd));

  function run(args: string[], env = process.env) {
    return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env });
  }

  it('keeps empty and populated snapshot lists on stdout in quiet mode', () => {
    const empty = run(['-q', 'snapshot', 'list']);
    expect(empty.status).toBe(0);
    expect(empty.stdout).toContain('No snapshots found');
    expect(empty.stderr).toBe('');

    expect(run(['snapshot', 'create', 'before-update']).status).toBe(0);
    const populated = run(['-q', 'snapshot', 'list']);
    expect(populated.status).toBe(0);
    expect(populated.stdout).toContain('before-update');
    expect(populated.stderr).toBe('');
  });

  it('keeps the requested setup plan in quiet mode', () => {
    const result = run(['-q', 'setup', '--dry-run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Would run in .: npm ci');
  });

  it('explains strict validation failures even in quiet mode', () => {
    fs.appendFileSync(path.join(cwd, '.dev-env.yml'), '\ndependencis: []\n');
    const result = run(['-q', 'validate', '--strict']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('dependencis');
  });

  it('does not color redirected output or diagnostics with NO_COLOR', () => {
    const result = run(['-v', 'setup', '--dry-run'], { ...process.env, NO_COLOR: '1' });
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).not.toContain('\x1b[');
  });

  it('prints only compose YAML on stdout in verbose mode', () => {
    const result = run(['-v', 'generate', '--dry-run']);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('[DEBUG]');
    expect(result.stdout + result.stderr).not.toContain('\x1b[');
    expect(yaml.load(result.stdout)).toHaveProperty('services.redis_1.image', 'redis');
  });

  it('exits cleanly when a reader closes the pipe early', async () => {
    const child = spawn(process.execPath, [cli, '-v', 'generate', '--dry-run'], { cwd });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.stdout.destroy();
    const status = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    expect(stderr).not.toContain('EPIPE');
    expect(status).toBe(0);
  });
});
