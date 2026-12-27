import * as path from 'path';
import * as fs from 'fs-extra';
import { runSetup } from '../../src/commands/setup';
import { exec as execFn } from '../../src/utils/exec';
import { logger } from '../../src/utils/logger';

jest.mock('../../src/utils/exec', () => ({
  exec: jest.fn().mockResolvedValue({ exitCode: 0, stdout: '', stderr: '' }),
}));

describe('setup command', () => {
  let tempDir: string;
  const originalCwd = process.cwd();

  beforeEach(async () => {
    jest.spyOn(logger, 'warn').mockImplementation();
    jest.spyOn(logger, 'info').mockImplementation();
    jest.spyOn(logger, 'success').mockImplementation();
    jest.spyOn(logger, 'debug').mockImplementation();
    tempDir = path.join(require('os').tmpdir(), `devkit-setup-${Date.now()}`);
    await fs.ensureDir(tempDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.remove(tempDir).catch(() => {});
    jest.mocked(execFn).mockClear();
    jest.restoreAllMocks();
  });

  it('throws when .dev-env.yml is not found', async () => {
    process.chdir(tempDir);
    await expect(runSetup({ dryRun: true })).rejects.toThrow(/Configuration file not found|\.dev-env\.yml/);
  });

  it.each([
    'dependencies:\n  - {type: custom, command: echo hi, path: package.json}',
    'databases:\n  - type: postgresql\n    migrations:\n      - {command: echo hi, path: package.json}',
    'databases:\n  - type: postgresql\n    seed: {command: echo hi, path: package.json}',
  ])('rejects a file path in dry-run: %s', async (config) => {
    await fs.writeFile(path.join(tempDir, 'package.json'), '{}');
    await fs.writeFile(path.join(tempDir, '.dev-env.yml'), `name: setup-test\n${config}`);
    process.chdir(tempDir);

    await expect(runSetup({ dryRun: true })).rejects.toThrow(
      /Working directory is not a directory: .*package\.json/
    );
    expect(execFn).not.toHaveBeenCalled();
  });

  it('can still preview a directory that an earlier command will create', async () => {
    await fs.writeFile(
      path.join(tempDir, '.dev-env.yml'),
      [
        'name: setup-test',
        'dependencies:',
        '  - {type: custom, command: mkdir generated, path: .}',
        '  - {type: custom, command: echo hi, path: generated}',
      ].join('\n')
    );
    process.chdir(tempDir);
    await runSetup({ dryRun: true });
    expect(execFn).not.toHaveBeenCalled();
  });

  it('runs dry-run without executing commands when config is valid', async () => {
    await fs.writeFile(
      path.join(tempDir, '.dev-env.yml'),
      'name: setup-test\nversion: "1.0.0"\ndependencies: []\ndatabases: []'
    );
    process.chdir(tempDir);

    await runSetup({ dryRun: true });
    expect(execFn).not.toHaveBeenCalled();
  });

  it('skipDeps skips dependency installation when config has dependencies', async () => {
    await fs.writeFile(
      path.join(tempDir, '.dev-env.yml'),
      [
        'name: setup-test',
        'dependencies:',
        '  - type: npm',
        '    command: npm install',
        '    path: .',
        'databases: []',
      ].join('\n')
    );
    process.chdir(tempDir);

    await runSetup({ skipDeps: true });
    expect(execFn).not.toHaveBeenCalled();
  });

  it('throws when dependency command is empty', async () => {
    await fs.writeFile(
      path.join(tempDir, '.dev-env.yml'),
      [
        'name: setup-test',
        'dependencies:',
        '  - type: npm',
        '    command: ""',
        '    path: .',
        'databases: []',
      ].join('\n')
    );
    process.chdir(tempDir);

    await expect(runSetup({ dryRun: true })).rejects.toThrow(/Empty command/);
  });

  it('skipDb skips migrations and seed when config has databases with migrations', async () => {
    await fs.writeFile(
      path.join(tempDir, '.dev-env.yml'),
      [
        'name: setup-test',
        'dependencies: []',
        'databases:',
        '  - type: postgresql',
        '    port: 5432',
        '    host: localhost',
        '    migrations:',
        '      - path: .',
        '        command: echo migrate',
        '    seed:',
        '      command: echo seed',
      ].join('\n')
    );
    process.chdir(tempDir);

    await runSetup({ skipDb: true });
    expect(execFn).not.toHaveBeenCalled();
  });

  it('runs dependency command when config has dependencies and skipDeps is false', async () => {
    await fs.writeFile(
      path.join(tempDir, '.dev-env.yml'),
      [
        'name: setup-test',
        'dependencies:',
        '  - type: npm',
        '    command: npm install',
        '    path: .',
        'databases: []',
      ].join('\n')
    );
    process.chdir(tempDir);

    await runSetup({ skipDeps: false });

    expect(execFn).toHaveBeenCalled();
    expect(execFn).toHaveBeenCalledWith('npm install', [], expect.objectContaining({ shell: true }));
  });

  it('runs migration command when config has migrations and skipDb is false', async () => {
    await fs.writeFile(
      path.join(tempDir, '.dev-env.yml'),
      [
        'name: setup-test',
        'dependencies: []',
        'databases:',
        '  - type: postgresql',
        '    port: 5432',
        '    migrations:',
        '      - path: .',
        '        command: npm run migrate',
        '    seed:',
        '      command: npm run seed',
      ].join('\n')
    );
    process.chdir(tempDir);

    await runSetup({ skipDeps: true, skipDb: false });

    expect(execFn).toHaveBeenCalled();
    const calls = (execFn as jest.Mock).mock.calls as [string, string[], Record<string, unknown>][];
    const migrateCall = calls.find((c) => c[0] === 'npm run migrate');
    expect(migrateCall).toBeDefined();
    const seedCall = calls.find((c) => c[0] === 'npm run seed');
    expect(seedCall).toBeDefined();
  });

  it('runs seed in the configured seed path', async () => {
    await fs.ensureDir(path.join(tempDir, 'scripts'));
    await fs.writeFile(
      path.join(tempDir, '.dev-env.yml'),
      [
        'name: setup-test',
        'dependencies: []',
        'databases:',
        '  - type: postgresql',
        '    port: 5432',
        '    seed:',
        '      command: npm run seed',
        '      path: ./scripts',
      ].join('\n')
    );
    process.chdir(tempDir);

    await runSetup({ skipDeps: true, skipDb: false });

    const calls = (execFn as jest.Mock).mock.calls as [string, string[], Record<string, unknown>][];
    const seedCall = calls.find((c) => c[0] === 'npm run seed');
    expect(seedCall).toBeDefined();
    expect(seedCall![2].cwd).toBe(path.resolve(tempDir, './scripts'));
  });

  it('rejects a blank seed command in a dry run too (same rule as a real run)', async () => {
    await fs.writeFile(
      path.join(tempDir, '.dev-env.yml'),
      ['name: setup-test', 'databases:', '  - type: postgresql', '    seed:', "      command: '  '"].join('\n')
    );
    process.chdir(tempDir);

    await expect(runSetup({ dryRun: true })).rejects.toThrow(/Empty command/);
    await expect(runSetup({})).rejects.toThrow(/Empty command/);
    expect(execFn).not.toHaveBeenCalled();
  });
});
