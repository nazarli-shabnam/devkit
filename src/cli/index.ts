#!/usr/bin/env node

import { Command } from 'commander';
import { logger, LogLevel } from '../utils/logger';
import { detectOS } from '../utils/platform';
import * as fs from 'fs';
import * as path from 'path';

let version = '0.0.0';
try {
  const packageJsonPath = path.join(__dirname, '../../package.json');
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
  version = packageJson.version ?? '0.0.0';
} catch {
  // Fallback if package.json cannot be read (e.g. bundled builds)
}

import { runSetup } from '../commands/setup';
import { runGenerate } from '../commands/generate';
import { runValidate } from '../commands/validate';
import { runInit, isInteractive } from '../commands/init';
import { runSnapshotCreate, runSnapshotList, runSnapshotRestore, runSnapshotDelete } from '../commands/snapshot';
import { runShareExport, runShareImport } from '../commands/share';
import { runPathSetup } from '../commands/path-setup';
import { findProjectRoot } from '../core/config/loader';

// A downstream reader such as head can finish before all output is written.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error;
});

const program = new Command();

program
  .name('envkit')
  .description('Local Dev Environment Manager - One-command project setup and environment management')
  .version(version);

program
  .option('-v, --verbose', 'Enable verbose logging')
  .option('-q, --quiet', 'Hide progress, keeping requested output and strict validation failures')
  .hook('preAction', (thisCommand, action) => {
    if (thisCommand.opts().verbose) {
      logger.setLevel(LogLevel.DEBUG);
    } else if (thisCommand.opts().quiet) {
      const strict = action.name() === 'validate' && action.opts().strict;
      logger.setLevel(strict ? LogLevel.WARN : LogLevel.ERROR);
    }

    const os = detectOS();
    logger.debug(`Running on ${os}`);
  });

program
  .command('init')
  .description('Create .dev-env.yml interactively (wizard)')
  .action(async () => {
    try {
      if (!isInteractive()) {
        logger.error('Run `envkit init` in a terminal to create a config file.');
        process.exit(1);
      }
      const projectRoot = await findProjectRoot();
      await runInit(projectRoot);
    } catch (err: unknown) {
      logger.error((err as Error).message ?? 'Init failed');
      process.exit(1);
    }
  });

program
  .command('setup')
  .description('Set up the development environment')
  .option('--skip-deps', 'Skip dependency installation')
  .option('--skip-db', 'Skip database setup')
  .option('--dry-run', 'Preview changes without executing')
  .action(async (options) => {
    try {
      await runSetup({
        skipDeps: options.skipDeps,
        skipDb: options.skipDb,
        dryRun: options.dryRun,
      });
    } catch (err: any) {
      logger.error(err.message ?? 'Setup failed');
      process.exit(1);
    }
  });

program
  .command('validate')
  .description('Validate .dev-env.yml (and .env) without running setup or generate')
  .option('--strict', 'Fail on warnings or unresolved ${VAR} references')
  .action(async (options) => {
    try {
      await runValidate({ strict: options.strict });
    } catch (err: unknown) {
      logger.error((err as Error).message ?? 'Validation failed');
      process.exit(1);
    }
  });

const snapshotCommand = program
  .command('snapshot')
  .description('Manage environment snapshots');

snapshotCommand
  .command('create')
  .description('Create a new snapshot')
  .argument('[name]', 'Snapshot name')
  .option('-f, --force', 'Replace an existing snapshot with the same name')
  .action(async (name, options) => {
    try {
      await runSnapshotCreate(name, { force: options.force });
    } catch (err: unknown) {
      logger.error((err as Error).message ?? 'Snapshot create failed');
      process.exit(1);
    }
  });

snapshotCommand
  .command('list')
  .description('List all snapshots')
  .action(async () => {
    try {
      await runSnapshotList();
    } catch (err: unknown) {
      logger.error((err as Error).message ?? 'Snapshot list failed');
      process.exit(1);
    }
  });

snapshotCommand
  .command('restore')
  .description('Restore .dev-env.yml from a snapshot (backs up current config first)')
  .argument('<name>', 'Snapshot name')
  .option('-y, --yes', 'Skip the overwrite confirmation prompt')
  .action(async (name, options) => {
    try {
      await runSnapshotRestore(name, { yes: options.yes });
    } catch (err: unknown) {
      logger.error((err as Error).message ?? 'Snapshot restore failed');
      process.exit(1);
    }
  });

snapshotCommand
  .command('delete')
  .description('Delete a snapshot')
  .argument('<name>', 'Snapshot name')
  .action(async (name) => {
    try {
      await runSnapshotDelete(name);
    } catch (err: unknown) {
      logger.error((err as Error).message ?? 'Snapshot delete failed');
      process.exit(1);
    }
  });

program
  .command('generate')
  .description('Generate docker-compose.yml from configuration')
  .option('-o, --output <file>', 'Output file path (default: docker.output_file from the config, else docker-compose.yml, in the project root)')
  .option('--dry-run', 'Print the generated compose to stdout without writing a file')
  .option('-f, --force', 'Overwrite an existing file that was not generated by envkit')
  .action(async (options) => {
    try {
      await runGenerate({ output: options.output, dryRun: options.dryRun, force: options.force });
    } catch (err: any) {
      logger.error(err.message ?? 'Generate failed');
      process.exit(1);
    }
  });

const shareCommand = program
  .command('share')
  .description('Share development environments');

shareCommand
  .command('export')
  .description('Export sanitized configuration for sharing (no secrets)')
  .option('-o, --output <file>', 'Output file path (default: dev-env.shared.yml in the project root)')
  .option('-f, --force', 'Overwrite an existing file that was not generated by envkit')
  .action(async (options) => {
    try {
      await runShareExport({ output: options.output, force: options.force });
    } catch (err: unknown) {
      logger.error((err as Error).message ?? 'Share export failed');
      process.exit(1);
    }
  });

shareCommand
  .command('import')
  .description('Import shared configuration into project')
  .argument('<file>', 'Configuration file to import')
  .option('-o, --output <file>', 'Output file path (default: .dev-env.yml in the project root)')
  .option('--validate-only', 'Validate the file without writing it')
  .option('-f, --force', 'Overwrite the target without asking (the current project config is still backed up)')
  .action(async (file, options) => {
    try {
      await runShareImport(file, { output: options.output, validateOnly: options.validateOnly, force: options.force });
    } catch (err: unknown) {
      logger.error((err as Error).message ?? 'Share import failed');
      process.exit(1);
    }
  });

program
  .command('path-setup')
  .alias('pathsetup')
  .description('Add envkit to your PATH so you can run "envkit" from any folder')
  .action(async () => {
    try {
      await runPathSetup();
    } catch (err: unknown) {
      logger.error((err as Error).message ?? 'Path setup failed');
      process.exit(1);
    }
  });

program.parseAsync().catch((error: any) => {
  if (error.code !== 'commander.helpDisplayed' && error.code !== 'commander.help') {
    logger.error(error.message || 'An error occurred');
    process.exit(1);
  }
});
