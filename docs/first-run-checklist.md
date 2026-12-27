# First run checklist

A short checklist for setting up a project with devkit for the first time.

## Before you run setup

- [ ] Node.js 18 or newer is installed.
- [ ] Docker is running if the config asks for services.
- [ ] The project has a `.dev-env.yml` file, or you have copied `.dev-env.example.yml` as a starting point.
- [ ] Ports named in the config are free on your machine.
- [ ] Real secrets stay in `.env`, not in the shared config file.

## Run and verify

- [ ] Run `devkit setup` from the project root.
- [ ] Read any warning about an existing `.env` before letting devkit replace it.
- [ ] Run `devkit doctor` and fix anything it flags.
- [ ] Run `devkit status` to confirm the expected services are up.
- [ ] Start the app and check it can reach its database and cache.

## If something fails

- Note which phase failed: dependencies, environment, services, migrations, or seed.
- Re-run with `devkit setup --verbose` and keep the full output.
- Check that migration and seed commands in the config work when run by hand.
