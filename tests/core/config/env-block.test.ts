import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs-extra';
import { loadConfig, loadRawConfig, findUnresolvedVars } from '../../../src/core/config/loader';
import { runValidate } from '../../../src/commands/validate';
import { logger } from '../../../src/utils/logger';

describe('${VAR} references to the config env: block', () => {
  let tempDir: string;
  const originalCwd = process.cwd();
  const config = [
    'name: x',
    'env:',
    '  HOST: db.local',
    '  URL: postgres://${HOST}/app',
    'databases:',
    '  - type: redis',
    '    host: ${HOST}',
    '',
  ].join('\n');

  beforeEach(async () => {
    jest.spyOn(logger, 'warn').mockImplementation();
    jest.spyOn(logger, 'success').mockImplementation();
    jest.spyOn(logger, 'debug').mockImplementation();
    tempDir = path.join(os.tmpdir(), `devkit-envblock-${Date.now()}-${Math.floor(performance.now())}`);
    await fs.ensureDir(tempDir);
    await fs.writeFile(path.join(tempDir, '.dev-env.yml'), config);
    delete process.env.HOST;
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.remove(tempDir).catch(() => {});
    jest.restoreAllMocks();
  });

  it('loadConfig resolves references to variables defined in the env block (no warning)', async () => {
    const loaded = await loadConfig(tempDir);
    expect(loaded.env.URL).toBe('postgres://db.local/app');
    expect(loaded.databases[0].host).toBe('db.local');
    expect(logger.warn).not.toHaveBeenCalledWith(expect.stringContaining('HOST'));
  });

  it('keeps unquoted dates as strings during loading and strict validation', async () => {
    const content = [
      'name: 2024-01-01',
      'version: 2024-02-29',
      'env:',
      '  API_VERSION: 2024-03-01',
      '  RELEASE: ${API_VERSION}',
      '  BUILT_AT: 2024-03-01T08:30:00+02:00',
    ].join('\n');
    await fs.writeFile(path.join(tempDir, '.dev-env.yml'), content);

    const loaded = await loadConfig(tempDir);
    expect(loaded.name).toBe('2024-01-01');
    expect(loaded.version).toBe('2024-02-29');
    expect(loaded.env).toEqual({
      API_VERSION: '2024-03-01',
      RELEASE: '2024-03-01',
      BUILT_AT: '2024-03-01T08:30:00+02:00',
    });
    await expect(loadRawConfig(tempDir)).resolves.toMatchObject({
      env: { API_VERSION: '2024-03-01', RELEASE: '${API_VERSION}' },
    });
    process.chdir(tempDir);
    await expect(runValidate({ strict: true })).resolves.toBeUndefined();
  });

  it('still parses explicit !!timestamp tags alongside unquoted dates', async () => {
    const content = 'name: 2024-01-01\nmetadata: !!timestamp 2024-01-01\n';
    await fs.writeFile(path.join(tempDir, '.dev-env.yml'), content);
    await expect(loadRawConfig(tempDir)).resolves.toEqual({
      name: '2024-01-01',
      metadata: new Date('2024-01-01T00:00:00Z'),
    });
    await expect(loadConfig(tempDir)).resolves.toMatchObject({ name: '2024-01-01' });
  });

  it('preserves merge keys and other scalar types in the raw config', async () => {
    const content = 'name: x\n<<: { version: 2024-01-01 }\nenv: { PORT: 3000, ENABLED: true }\n';
    await fs.writeFile(path.join(tempDir, '.dev-env.yml'), content);
    await expect(loadRawConfig(tempDir)).resolves.toEqual({
      name: 'x',
      version: '2024-01-01',
      env: { PORT: 3000, ENABLED: true },
    });
  });

  it('agrees with findUnresolvedVars (nothing unresolved)', async () => {
    const yaml = require('js-yaml');
    expect(findUnresolvedVars(yaml.load(config))).toEqual([]);
  });

  it('validate --strict passes for the same config', async () => {
    process.chdir(tempDir);
    await expect(runValidate({ strict: true })).resolves.toBeUndefined();
  });

  it('still warns for a variable defined nowhere', async () => {
    await fs.writeFile(path.join(tempDir, '.dev-env.yml'), 'name: x\nenv:\n  URL: http://${NOPE_X}/\n');
    const loaded = await loadConfig(tempDir);
    expect(loaded.env.URL).toBe('http://${NOPE_X}/');
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('NOPE_X'));
  });

  describe('pass-through entries that name themselves', () => {
    afterEach(() => {
      delete process.env.ENVBLK_TOKEN;
      delete process.env.ENVBLK_PATH;
    });

    it('still reads ${X} from the ambient environment when the block says X: ${X}', async () => {
      process.env.ENVBLK_TOKEN = 'from-dotenv';
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), ['name: x', 'env:', '  ENVBLK_TOKEN: ${ENVBLK_TOKEN}', ''].join('\n'));
      const loaded = await loadConfig(tempDir);
      expect(loaded.env.ENVBLK_TOKEN).toBe('from-dotenv');
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('appends to the ambient value instead of repeating the suffix', async () => {
      process.env.ENVBLK_PATH = '/usr/bin';
      await fs.writeFile(path.join(tempDir, '.dev-env.yml'), ['name: x', 'env:', '  ENVBLK_PATH: ${ENVBLK_PATH}:/extra', ''].join('\n'));
      const loaded = await loadConfig(tempDir);
      expect(loaded.env.ENVBLK_PATH).toBe('/usr/bin:/extra');
    });
  });
});
