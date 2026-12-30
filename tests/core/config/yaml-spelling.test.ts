import * as fs from 'fs-extra';
import * as os from 'os';
import * as path from 'path';
import { findProjectRoot, loadConfig, loadConfigOrPromptInit, loadRawConfig } from '../../../src/core/config/loader';

describe('unsupported .dev-env.yaml spelling', () => {
  let root: string;
  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-yaml-')); });
  afterEach(async () => { await fs.remove(root); });

  it('does not silently select a parent config instead of the local .yaml file', async () => {
    const child = path.join(root, 'child');
    const subdir = path.join(child, 'src');
    await fs.ensureDir(subdir);
    await fs.writeFile(path.join(root, '.dev-env.yml'), 'name: parent\n');
    await fs.writeFile(path.join(child, '.dev-env.yaml'), 'name: child\n');
    await fs.writeFile(path.join(child, 'package.json'), '{}');
    await expect(findProjectRoot(subdir)).rejects.toThrow(path.join(child, '.dev-env.yaml'));
  });

  it('explains the unsupported spelling even without a parent config', async () => {
    await fs.writeFile(path.join(root, '.dev-env.yaml'), 'name: child\n');
    await expect(findProjectRoot(root)).rejects.toThrow(/rename.*\.dev-env\.yml/i);
    await expect(loadConfig(root)).rejects.toThrow(/rename.*\.dev-env\.yml/i);
    await expect(loadConfigOrPromptInit(root, { offerInit: false })).rejects.toThrow(/rename.*\.dev-env\.yml/i);
    await expect(loadRawConfig(root)).rejects.toThrow(/rename.*\.dev-env\.yml/i);
  });

  it('rejects ambiguous configurations when both spellings exist', async () => {
    await fs.writeFile(path.join(root, '.dev-env.yaml'), 'name: alternate\n');
    await fs.writeFile(path.join(root, '.dev-env.yml'), 'name: canonical\n');
    await expect(findProjectRoot(root)).rejects.toThrow(/both.*\.dev-env\.yaml.*\.dev-env\.yml/i);
    await expect(loadConfig(root)).rejects.toThrow(/both.*\.dev-env\.yaml.*\.dev-env\.yml/i);
  });

  it('still finds a nearer canonical file without inspecting unrelated parent configs', async () => {
    const child = path.join(root, 'child');
    await fs.ensureDir(child);
    await fs.writeFile(path.join(root, '.dev-env.yaml'), 'name: parent\n');
    await fs.writeFile(path.join(child, '.dev-env.yml'), 'name: child\n');
    await expect(findProjectRoot(child)).resolves.toBe(child);
    await expect(loadConfig(child)).resolves.toMatchObject({ name: 'child' });
  });
});
