# Sharing your config safely

A `.dev-env.yml` file is meant to be committed and shared with your team. Keep it useful for everyone by following a few simple rules.

## Do share

- Service names, ports, and image tags that every developer needs.
- Dependency install steps and database migration commands.
- Seed data that contains no real user information.
- Placeholder values that show the shape of a required setting.

## Do not share

- API keys, tokens, passwords, or private keys.
- Personal file paths from one developer machine.
- Production database URLs or production data.

## Before you commit

1. Run `devkit export` if you need a portable copy for another machine.
2. Read the exported file once and confirm that secrets are placeholders.
3. Ask a teammate to run `devkit setup` from a clean checkout.
4. Fix any step that only works because of files already on your machine.

If a real secret was committed by mistake, rotate it first and then remove it from the file. Deleting the line alone is not enough.
