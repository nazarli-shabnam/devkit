# Configuration review checklist

Use this checklist before sharing a `.dev-env.yml` file with a team. It helps reviewers confirm that the setup is reproducible and that local assumptions are documented.

## Project settings

- Confirm that the project name matches the repository or application name.
- Check that the Node.js version is supported by the project.
- Note any package manager setting that differs from the project default.

## Services and environment

- List each required service and the port it uses.
- Check for port conflicts with common local services.
- Keep secrets out of the committed configuration.
- Document required environment variables without including real values.

## Setup steps

- Confirm that database creation, migrations, and seed steps run in the correct order.
- Make custom commands safe to run more than once where possible.
- Explain any step that needs network access or administrator permission.

## Verification

- Run `devkit doctor` and resolve reported problems.
- Run `devkit setup` from a clean checkout where possible.
- Start the application and confirm that it can reach its services.
- Record the operating system and tool versions used for the test.
