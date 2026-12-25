import * as path from 'path';
import * as fs from 'fs-extra';
import {
  sanitizeConfigForShare,
  runShareExport,
  runShareImport,
} from '../../src/commands/share';
import { logger } from '../../src/utils/logger';

jest.spyOn(logger, 'debug').mockImplementation();

describe('share command', () => {
  let tempDir: string;
  const originalCwd = process.cwd();

  beforeEach(async () => {
    jest.spyOn(logger, 'info').mockImplementation();
    jest.spyOn(logger, 'success').mockImplementation();
    jest.spyOn(logger, 'warn').mockImplementation();
    tempDir = path.join(require('os').tmpdir(), `devkit-share-${Date.now()}`);
    await fs.ensureDir(tempDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.remove(tempDir).catch(() => {});
    jest.restoreAllMocks();
  });

  describe('sanitizeConfigForShare', () => {
    it('replaces database password and user with placeholders', () => {
      const config = {
        name: 'test',
        databases: [
          {
            type: 'postgresql' as const,
            port: 5432,
            user: 'admin',
            password: 'secret123',
            database: 'mydb',
          },
        ],
      };
      const out = sanitizeConfigForShare(config as any);
      expect(out.databases).toHaveLength(1);
      expect(out.databases![0].user).toBe('${DB_USER}');
      expect(out.databases![0].password).toBe('${DB_PASSWORD}');
      expect(out.databases![0].database).toBe('mydb');
    });

    it('masks secret-looking env values and keeps ordinary ones', () => {
      const config = {
        name: 'test',
        env: { API_KEY: 'sk-secret', PORT: '3000' },
      };
      const out = sanitizeConfigForShare(config as any);
      expect(out.env).toEqual({ API_KEY: '${API_KEY}', PORT: '3000' });
    });

    it('leaves databases without password unchanged except user placeholder', () => {
      const config = {
        name: 'test',
        databases: [{ type: 'redis' as const, port: 6379 }],
      };
      const out = sanitizeConfigForShare(config as any);
      expect(out.databases).toHaveLength(1);
      expect(out.databases![0].port).toBe(6379);
      expect(out.databases![0]).not.toHaveProperty('password');
    });

    it('sanitizes health_checks connection_string and url with credentials', () => {
      const config = {
        name: 'test',
        databases: [],
        health_checks: [
          { name: 'db', type: 'postgresql', connection_string: 'postgres://u:p@host/db' },
          { name: 'api', type: 'http', url: 'https://user:pass@example.com/health' },
        ],
      };
      const out = sanitizeConfigForShare(config as any);
      expect(out.health_checks).toHaveLength(2);
      // two health checks: placeholders are unique per check so they cannot collide
      expect(out.health_checks![0].connection_string).toBe('${DB_CONNECTION_STRING}');
      expect(out.health_checks![1].url).toBe('${API_URL}');
    });

    it('leaves health_checks url without credentials unchanged', () => {
      const config = {
        name: 'test',
        health_checks: [{ name: 'ping', type: 'http', url: 'https://example.com/health' }],
      };
      const out = sanitizeConfigForShare(config as any);
      expect(out.health_checks![0].url).toBe('https://example.com/health');
    });

    it('sanitizes url with credentials in query params (password=)', () => {
      const config = {
        name: 'test',
        health_checks: [
          { name: 'svc', type: 'http', url: 'https://example.com/check?password=secret&foo=bar' },
        ],
      };
      const out = sanitizeConfigForShare(config as any);
      expect(out.health_checks![0].url).toBe('${HEALTH_CHECK_URL}');
    });

    it('sanitizes url with userinfo (user:pass@host)', () => {
      const config = {
        name: 'test',
        health_checks: [
          { name: 'svc', type: 'http', url: 'https://admin:s3cret@api.example.com/health' },
        ],
      };
      const out = sanitizeConfigForShare(config as any);
      expect(out.health_checks![0].url).toBe('${HEALTH_CHECK_URL}');
    });

    it('leaves plain redis url without credentials unchanged', () => {
      const config = {
        name: 'test',
        health_checks: [
          { name: 'cache', type: 'redis', url: 'redis://localhost:6379' },
        ],
      };
      const out = sanitizeConfigForShare(config as any);
      expect(out.health_checks![0].url).toBe('redis://localhost:6379');
    });
  });

  describe('runShareExport', () => {
    it('throws when .dev-env.yml is not found', async () => {
      process.chdir(tempDir);
      await expect(runShareExport()).rejects.toThrow(
        /Configuration file not found|\.dev-env\.yml/
      );
    });

    it('writes sanitized YAML to output file', async () => {
      const configYaml = [
        'name: export-test',
        'version: "1.0.0"',
        'databases:',
        '  - type: postgresql',
        '    port: 5432',
        '    user: myuser',
        '    password: mypass',
        '    database: app',
      ].join('\n');
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), configYaml);
      process.chdir(tempDir);

      await runShareExport({ output: 'dev-env.shared.yml' });

      const outPath = path.join(tempDir, 'dev-env.shared.yml');
      expect(await fs.pathExists(outPath)).toBe(true);
      const content = await fs.readFile(outPath, 'utf-8');
      expect(content).toContain('${DB_USER}');
      expect(content).toContain('${DB_PASSWORD}');
      expect(content).not.toContain('mypass');
      expect(content).not.toContain('myuser');
      expect(logger.success).toHaveBeenCalledWith(
        expect.stringContaining('dev-env.shared.yml')
      );
    });

    it('writes to cwd (not project root) when run from subdirectory', async () => {
      const subDir = path.join(tempDir, 'sub', 'deep');
      await fs.ensureDir(subDir);
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: root\nversion: "1.0.0"\ndatabases: []');
      process.chdir(subDir);

      await runShareExport({ output: 'my-export.yml' });

      const inCwd = path.join(subDir, 'my-export.yml');
      const inRoot = path.join(tempDir, 'my-export.yml');
      expect(await fs.pathExists(inCwd)).toBe(true);
      expect(await fs.pathExists(inRoot)).toBe(false);
      const content = await fs.readFile(inCwd, 'utf-8');
      expect(content).toMatch(/name:\s*root/);
    });

    it('uses default output filename when output is empty string', async () => {
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x\nversion: "1.0.0"\ndatabases: []');
      process.chdir(tempDir);

      await runShareExport({ output: '' });

      expect(await fs.pathExists(path.join(tempDir, 'dev-env.shared.yml'))).toBe(true);
    });
  });

  describe('runShareImport', () => {
    it('accepts unquoted dates when importing a shared config', async () => {
      process.chdir(tempDir);
      const sharedPath = path.join(tempDir, 'shared.yml');
      await fs.writeFile(sharedPath, 'name: 2024-01-01\nversion: 2024-02-29\nenv:\n  API_VERSION: 2024-03-01\n');
      await expect(runShareImport(sharedPath, { validateOnly: true })).resolves.toBeUndefined();
    });

    it('throws when import file does not exist', async () => {
      process.chdir(tempDir);
      await expect(
        runShareImport(path.join(tempDir, 'missing.yml'))
      ).rejects.toThrow(/File not found|missing\.yml/);
    });

    it('throws when YAML is invalid', async () => {
      const badPath = path.join(tempDir, 'bad.yml');
      await fs.writeFile(badPath, 'not: valid: yaml: [');
      process.chdir(tempDir);

      await expect(runShareImport(badPath)).rejects.toThrow(/Invalid YAML/);
    });

    it('throws when config schema is invalid', async () => {
      const badPath = path.join(tempDir, 'no-name.yml');
      await fs.writeFile(badPath, 'version: "1.0.0"\ndatabases: []');
      process.chdir(tempDir);

      await expect(runShareImport(badPath)).rejects.toThrow(/Invalid dev-env config|name/);
    });

    it('writes valid shared config to .dev-env.yml', async () => {
      const sharedPath = path.join(tempDir, 'shared.yml');
      await fs.writeFile(
        sharedPath,
        'name: imported\nversion: "1.0.0"\ndatabases:\n  - type: redis\n    port: 6379'
      );
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: original');
      process.chdir(tempDir);

      await runShareImport(sharedPath, { output: '.dev-env.yml', force: true });

      const content = await fs.readFile(path.join(tempDir, '.dev-env.yml'), 'utf-8');
      expect(content).toMatch(/name:\s*imported/);
      expect(content).toMatch(/redis|6379/);
      expect(logger.success).toHaveBeenCalledWith(
        expect.stringContaining('.dev-env.yml')
      );
    });

    it('writes to cwd (not project root) when run from subdirectory', async () => {
      const subDir = path.join(tempDir, 'sub', 'deep');
      await fs.ensureDir(subDir);
      await fs.writeFile(path.join(tempDir, 'in.yml'), 'name: imported-cwd\nversion: "1.0.0"\ndatabases: []');
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: root');
      process.chdir(subDir);

      await runShareImport(path.join(tempDir, 'in.yml'), { output: 'local-config.yml' });

      const inCwd = path.join(subDir, 'local-config.yml');
      const inRoot = path.join(tempDir, 'local-config.yml');
      expect(await fs.pathExists(inCwd)).toBe(true);
      expect(await fs.pathExists(inRoot)).toBe(false);
      const content = await fs.readFile(inCwd, 'utf-8');
      expect(content).toMatch(/imported-cwd/);
    });

    it('validate-only does not write any file', async () => {
      const sharedPath = path.join(tempDir, 'shared.yml');
      await fs.writeFile(sharedPath, 'name: imported\nversion: "1.0.0"\ndatabases: []');
      process.chdir(tempDir);

      await runShareImport(sharedPath, { validateOnly: true });

      expect(await fs.pathExists(path.join(tempDir, '.dev-env.yml'))).toBe(false);
      expect(logger.success).toHaveBeenCalledWith(expect.stringContaining('valid'));
    });

    it('validate-only still rejects an invalid config', async () => {
      const badPath = path.join(tempDir, 'bad.yml');
      await fs.writeFile(badPath, 'version: "1.0.0"');
      process.chdir(tempDir);

      await expect(runShareImport(badPath, { validateOnly: true })).rejects.toThrow(
        /Invalid dev-env config|name/
      );
    });
  });
});
