import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs-extra';
import { runShareImport } from '../../src/commands/share';
import { logger } from '../../src/utils/logger';

describe('share import names unknown keys instead of silently dropping them', () => {
  let tempDir: string;
  const originalCwd = process.cwd();

  beforeEach(async () => {
    jest.spyOn(logger, 'info').mockImplementation();
    jest.spyOn(logger, 'success').mockImplementation();
    jest.spyOn(logger, 'debug').mockImplementation();
    jest.spyOn(logger, 'warn').mockImplementation();
    tempDir = path.join(os.tmpdir(), `devkit-share-unknown-${Date.now()}-${Math.floor(performance.now())}`);
    await fs.ensureDir(tempDir);
    process.chdir(tempDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.remove(tempDir).catch(() => {});
    jest.restoreAllMocks();
  });

  const misspelled = ['name: t', 'dependancies:', '  - type: npm', '    command: npm i', ''].join('\n');

  const warnText = (): string => (logger.warn as jest.Mock).mock.calls.map((c) => c[0]).join('\n');

  it('names the unknown key in --validate-only mode', async () => {
    await fs.writeFile(path.join(tempDir, 'shared.yml'), misspelled);
    await runShareImport('shared.yml', { validateOnly: true });
    const text = warnText();
    expect(text).toContain('dependancies');
    expect(text).toContain('dependencies'); // the suggestion
  });

  it('names the unknown key on a real import, and still writes the known parts', async () => {
    await fs.writeFile(path.join(tempDir, 'shared.yml'), misspelled);
    await runShareImport('shared.yml', { output: 'imported.yml' });
    expect(warnText()).toContain('dependancies');
    const written = await fs.readFile(path.join(tempDir, 'imported.yml'), 'utf8');
    expect(written).toContain('name: t');
  });

  it('says nothing about unknown keys for a clean config', async () => {
    await fs.writeFile(path.join(tempDir, 'shared.yml'), 'name: t\ndatabases:\n  - type: redis\n');
    await runShareImport('shared.yml', { validateOnly: true });
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
