# Setup order checklist

Use this order when preparing a project with DevKit for the first time.

1. Install DevKit and confirm the `devkit` command is available.
2. Add or review `.dev-env.yml` in the project root.
3. Check that required services and ports are free.
4. Run `devkit setup` from the project root.
5. Review any generated Docker Compose or environment files before committing them.
6. Start the project and confirm the database migrations and seed data completed.

If setup stops partway through, save the first error shown and note which step failed. Remove passwords, tokens, and private connection strings before sharing logs.
