import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs-extra';
import { loadConfig } from '../../../src/core/config/loader';
import { DevEnvConfigSchema } from '../../../src/types/config';
import { logger } from '../../../src/utils/logger';

describe('empty config sections', () => {
  const minimal = DevEnvConfigSchema.parse({ name: 'x' });

  it.each(['dependencies', 'databases', 'services', 'env', 'health_checks', 'snapshot', 'docker'])(
    'treats an empty "%s:" like a missing one',
    (section) => {
      expect(DevEnvConfigSchema.parse({ name: 'x', [section]: null })).toEqual(minimal);
    }
  );

  it('still rejects an empty name and sections of the wrong type', () => {
    expect(DevEnvConfigSchema.safeParse({ name: null }).success).toBe(false);
    expect(DevEnvConfigSchema.safeParse({ name: 'x', services: 'rabbitmq' }).success).toBe(false);
    expect(DevEnvConfigSchema.safeParse({ name: 'x', env: [] }).success).toBe(false);
  });

  it('loads the shipped .dev-env.example.yml without unknown keys', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-example-'));
    const warn = jest.spyOn(logger, 'warn').mockImplementation();
    try {
      await fs.copy(path.resolve(__dirname, '../../../.dev-env.example.yml'), path.join(root, '.dev-env.yml'));
      const config = await loadConfig(root);
      expect(config.name).toBe('my-project');
      expect(config.services).toEqual([]);
      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('Unknown config key'));
    } finally {
      warn.mockRestore();
      await fs.remove(root);
    }
  });
});
