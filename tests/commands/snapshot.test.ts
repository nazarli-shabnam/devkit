import * as path from 'path';
import * as fs from 'fs-extra';
import { runSnapshotCreate, runSnapshotList, runSnapshotRestore, runSnapshotDelete } from '../../src/commands/snapshot';
import { listSnapshots } from '../../src/core/snapshot/storage';
import { loadConfig } from '../../src/core/config/loader';
import { logger } from '../../src/utils/logger';

describe('snapshot commands', () => {
  let tempDir: string;
  const originalCwd = process.cwd();

  beforeEach(async () => {
    jest.spyOn(logger, 'info').mockImplementation();
    jest.spyOn(logger, 'success').mockImplementation();
    jest.spyOn(logger, 'step').mockImplementation();
    jest.spyOn(logger, 'output').mockImplementation();
    jest.spyOn(logger, 'warn').mockImplementation();
    jest.spyOn(logger, 'debug').mockImplementation();
    tempDir = path.join(require('os').tmpdir(), `devkit-snapshot-cmd-${Date.now()}`);
    await fs.ensureDir(tempDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.remove(tempDir).catch(() => {});
    jest.restoreAllMocks();
  });

  describe('runSnapshotCreate', () => {
    it('throws when .dev-env.yml is not found', async () => {
      process.chdir(tempDir);
      await expect(runSnapshotCreate('my-snap')).rejects.toThrow(
        /Configuration file not found|\.dev-env\.yml/
      );
    });

    it('creates snapshot with given name and config', async () => {
      const configYaml = 'name: create-test\nversion: "1.0.0"\ndatabases: []';
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), configYaml);
      process.chdir(tempDir);

      await runSnapshotCreate('pre-migration');

      const snapshots = await listSnapshots(tempDir);
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0].name).toBe('pre-migration');
      const configPath = path.join(tempDir, '.devkit', 'snapshots', 'pre-migration', 'dev-env.yml');
      const content = await fs.readFile(configPath, 'utf-8');
      expect(content).toBe(configYaml);
    });

    it('uses default name when name is empty string', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);

      await runSnapshotCreate('  ');

      const snapshots = await listSnapshots(tempDir);
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0].name).toMatch(/^snapshot-\d{4}-\d{2}-\d{2}T/);
    });

    it('uses default name when name is undefined', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);

      await runSnapshotCreate(undefined);

      const snapshots = await listSnapshots(tempDir);
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0].name).toMatch(/^snapshot-/);
    });

    it('calls logger.success with snapshot name and createdAt', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);

      await runSnapshotCreate('my-snap');

      expect(logger.success).toHaveBeenCalledWith(
        expect.stringContaining('my-snap')
      );
      expect(logger.success).toHaveBeenCalledWith(
        expect.stringMatching(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
      );
    });

    it('creates snapshot with sanitized name when name has invalid chars', async () => {
      const configYaml = 'name: test\nversion: "1.0.0"';
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), configYaml);
      process.chdir(tempDir);

      await runSnapshotCreate('pre migration v1');

      const snapshots = await listSnapshots(tempDir);
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0].name).toBe('pre-migration-v1');
      const configPath = path.join(tempDir, '.devkit', 'snapshots', 'pre-migration-v1', 'dev-env.yml');
      expect(await fs.pathExists(configPath)).toBe(true);
    });
  });

  describe('runSnapshotList', () => {
    it('runs without error when no snapshots', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: list-test');
      process.chdir(tempDir);
      await expect(runSnapshotList()).resolves.toBeUndefined();
    });

    it('logs "No snapshots found" when no snapshots', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: list-test');
      process.chdir(tempDir);

      await runSnapshotList();

      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining('No snapshots found')
      );
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining('envkit snapshot create')
      );
    });

    it('lists created snapshots', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);
      await runSnapshotCreate('first');
      await runSnapshotCreate('second');

      await runSnapshotList();

      expect(logger.output).toHaveBeenCalledWith(expect.stringContaining('2 snapshot'));
      expect(logger.output).toHaveBeenCalledWith(expect.stringContaining('first'));
      expect(logger.output).toHaveBeenCalledWith(expect.stringContaining('second'));
    });

    it('lists snapshots in createdAt descending order', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);
      await runSnapshotCreate('old');
      await new Promise((r) => setTimeout(r, 10));
      await runSnapshotCreate('new');

      await runSnapshotList();

      const outputCalls = (logger.output as jest.Mock).mock.calls.map((c: unknown[]) => c[0] as string);
      expect(outputCalls[0]).toContain('2 snapshot');
      const infoCalls = outputCalls;
      const newIdx = infoCalls.findIndex((s) => s.includes('new'));
      const oldIdx = infoCalls.findIndex((s) => s.includes('old'));
      expect(newIdx).toBeLessThan(oldIdx);
    });
  });

  describe('runSnapshotRestore', () => {
    it('throws when name is empty or whitespace', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);

      await expect(runSnapshotRestore('')).rejects.toThrow(/Snapshot name is required/);
      await expect(runSnapshotRestore('   ')).rejects.toThrow(/Snapshot name is required/);
    });

    it('throws when snapshot does not exist', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);

      await expect(runSnapshotRestore('no-such-snap')).rejects.toThrow(
        /not found|envkit snapshot list/
      );
    });

    it('writes snapshot config to .dev-env.yml and calls logger.success', async () => {
      const configYaml = 'name: restored\nversion: "2.0.0"\ndatabases: []';
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: original');
      process.chdir(tempDir);
      await runSnapshotCreate('backup');
      await fs.writeFile(path.join(tempDir, '.devkit', 'snapshots', 'backup', 'dev-env.yml'), configYaml);

      await runSnapshotRestore('backup');

      const current = await fs.readFile(path.join(tempDir, '.dev-env.yml'), 'utf-8');
      expect(current).toBe(configYaml);
      expect(logger.success).toHaveBeenCalledWith(
        expect.stringContaining('Restored snapshot "backup"')
      );
      expect(logger.success).toHaveBeenCalledWith(
        expect.stringContaining('.dev-env.yml')
      );
    });

    it('restores using sanitized name when given name has spaces', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);
      await runSnapshotCreate('my backup');
      const configYaml = 'name: from-backup\nversion: "1.0"';
      await fs.writeFile(
        path.join(tempDir, '.devkit', 'snapshots', 'my-backup', 'dev-env.yml'),
        configYaml
      );

      await runSnapshotRestore('my backup');

      const current = await fs.readFile(path.join(tempDir, '.dev-env.yml'), 'utf-8');
      expect(current).toBe(configYaml);
    });

    it('backs up the current config to a pre-restore snapshot before overwriting', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: original');
      process.chdir(tempDir);
      await runSnapshotCreate('backup');
      await fs.writeFile(
        path.join(tempDir, '.devkit', 'snapshots', 'backup', 'dev-env.yml'),
        'name: from-backup'
      );

      await runSnapshotRestore('backup', { yes: true });

      const snapshots = await listSnapshots(tempDir);
      const preRestore = snapshots.find((s) => s.name.startsWith('pre-restore-'));
      expect(preRestore).toBeDefined();
      const backupYaml = await fs.readFile(
        path.join(tempDir, '.devkit', 'snapshots', preRestore!.name, 'dev-env.yml'),
        'utf-8'
      );
      expect(backupYaml).toBe('name: original');
    });
  });

  describe('runSnapshotDelete', () => {
    it('throws when name is empty', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);
      await expect(runSnapshotDelete('')).rejects.toThrow(/Snapshot name is required/);
    });

    it('throws when snapshot does not exist', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);
      await expect(runSnapshotDelete('nope')).rejects.toThrow(/not found|envkit snapshot list/);
    });

    it('removes an existing snapshot', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x');
      process.chdir(tempDir);
      await runSnapshotCreate('doomed');
      expect(await listSnapshots(tempDir)).toHaveLength(1);

      await runSnapshotDelete('doomed');

      expect(await listSnapshots(tempDir)).toHaveLength(0);
      expect(logger.success).toHaveBeenCalledWith(expect.stringContaining('doomed'));
    });
  });

  describe('config files that are not UTF-8', () => {
    // "é" is the single byte E9 in cp1252, which is not valid UTF-8.
    const cp1252 = Buffer.from('name: a\nenv:\n  GREETING: caf\u00e9\n', 'latin1');
    const utf16le = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('name: a\nenv:\n  GREETING: caf\u00e9\n', 'utf16le'),
    ]);

    it.each([
      ['cp1252', cp1252],
      ['UTF-16', utf16le],
    ])('backs up and restores a %s config byte for byte', async (_encoding, original) => {
      const configPath = path.join(tempDir, '.dev-env.yml');
      await fs.writeFile(configPath, 'name: clean\n');
      process.chdir(tempDir);
      await runSnapshotCreate('clean');

      await fs.writeFile(configPath, original);
      await runSnapshotRestore('clean', { yes: true });
      const backup = (await listSnapshots(tempDir)).find((s) => s.name.startsWith('pre-restore-'));
      await runSnapshotRestore(backup!.name, { yes: true });

      expect((await fs.readFile(configPath)).equals(original)).toBe(true);
    });

    it('snapshots a UTF-8 config with a byte order mark byte for byte', async () => {
      const configPath = path.join(tempDir, '.dev-env.yml');
      const original = Buffer.from('\ufeffname: caf\u00e9\n', 'utf-8');
      await fs.writeFile(configPath, original);
      process.chdir(tempDir);

      await runSnapshotCreate('bom');
      await fs.writeFile(configPath, 'name: other\n');
      await runSnapshotRestore('bom', { yes: true });

      expect((await fs.readFile(configPath)).equals(original)).toBe(true);
    });

    it.each([
      ['cp1252', cp1252],
      ['UTF-16', utf16le],
    ])('refuses to load a %s config and says how to fix it', async (_encoding, original) => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), original);

      await expect(loadConfig(tempDir)).rejects.toThrow(/\.dev-env\.yml is not valid UTF-8.*save the file as UTF-8/);
    });
  });
});
