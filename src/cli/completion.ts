import { Argument, Command } from 'commander';
import { findProjectRoot } from '../core/config/loader';
import { listSnapshots, sanitizeSnapshotName } from '../core/snapshot/storage';

// Pass only completed words as arguments. Each shell filters the current prefix.
const scripts = {
  bash: [
    '_envkit() {',
    '  local candidate',
    '  COMPREPLY=()',
    '  while IFS= read -r candidate; do',
    '    if [[ $candidate == "${COMP_WORDS[COMP_CWORD]}"* ]]; then',
    '      COMPREPLY+=("$candidate")',
    '    fi',
    '  done < <(envkit __complete -- "${COMP_WORDS[@]:1:COMP_CWORD-1}" 2>/dev/null)',
    '}',
    'complete -F _envkit envkit dev-env-kit',
  ],
  zsh: [
    '_envkit() {',
    '  local -a candidates',
    '  candidates=("${(@f)$(envkit __complete -- "${(@)words[2,CURRENT-1]}" 2>/dev/null)}")',
    '  compadd -- "${candidates[@]}"',
    '}',
    'compdef _envkit envkit dev-env-kit',
  ],
  powershell: [
    'Register-ArgumentCompleter -Native -CommandName envkit,dev-env-kit -ScriptBlock {',
    '  param($wordToComplete, $commandAst, $cursorPosition)',
    '  $words = @($commandAst.CommandElements | Select-Object -Skip 1 |',
    '    Where-Object { $_.Extent.EndOffset -lt $cursorPosition } |',
    '    ForEach-Object { $_.Extent.Text })',
    '  envkit __complete -- @words 2>$null | Where-Object { $_.StartsWith($wordToComplete) }',
    '}',
  ],
};

async function candidates(program: Command, words: string[]): Promise<string[]> {
  let command = program;
  let hasArgument = false;
  let expectingValue = false;
  for (const word of words) {
    if (expectingValue) {
      expectingValue = false;
    } else if (word.startsWith('-')) {
      expectingValue = command.options.some(option => option.required && (word === option.short || word === option.long));
    } else if (word) {
      const child = command.commands.find(cmd => cmd.name() === word);
      if (child) command = child;
      else hasArgument = true;
    }
  }
  if (expectingValue) return [];

  const choices = command.commands.filter(cmd => cmd.name() !== '__complete').map(cmd => cmd.name());
  const options = command === program ? program.options : [...program.options, ...command.options];
  for (const option of options) {
    if (option.short) choices.push(option.short);
    if (option.long) choices.push(option.long);
  }
  choices.push('-h', '--help');

  if (!hasArgument && command.name() === 'completion') choices.push(...Object.keys(scripts));
  if (!hasArgument && command.parent?.name() === 'snapshot' && ['restore', 'delete'].includes(command.name())) {
    const snapshots = await listSnapshots(await findProjectRoot());
    for (const { name } of snapshots) {
      // Snapshot metadata may have been edited outside envkit.
      if (typeof name === 'string' && sanitizeSnapshotName(name) === name) choices.push(name);
    }
  }
  return choices;
}

export function registerCompletion(program: Command): void {
  program.command('completion')
    .description('Print a shell completion script')
    .addArgument(new Argument('<shell>').choices(Object.keys(scripts)))
    .action((shell: keyof typeof scripts) => {
      console.log(scripts[shell].join('\n'));
    });

  program.command('__complete', { hidden: true })
    .argument('[words...]')
    .action(async (words: string[]) => {
      for (const choice of await candidates(program, words)) console.log(choice);
    });
}
