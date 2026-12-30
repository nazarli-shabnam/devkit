import * as path from 'path';
import { fileExists } from '../../utils/file-ops';

/** Do not silently skip a local config or create a second one with a different spelling. */
export async function assertSupportedConfigFilename(dir: string): Promise<void> {
  const alternate = path.join(dir, '.dev-env.yaml');
  if (!(await fileExists(alternate))) return;

  const canonical = path.join(dir, '.dev-env.yml');
  if (await fileExists(canonical)) {
    throw new Error(`Found both ${alternate} and ${canonical}. Keep only the intended configuration as .dev-env.yml.`);
  }
  throw new Error(`Unsupported config filename: ${alternate}. Please rename it to .dev-env.yml.`);
}
