# Accessibility

A development environment tool should give clear feedback in plain text and work well with keyboard driven workflows.

## Checks

- Keep success, warning, and error messages meaningful without colour.
- Avoid progress indicators that repeatedly announce the same state to a screen reader.
- Make every prompt keyboard accessible and show the default choice in words.
- Provide a non interactive option for commands used in scripts and documentation.
- Keep examples copyable and explain expected output after each command.
- Respect terminal width so tables and paths remain readable when text is enlarged.

## Reporting a barrier

Include the command, terminal, shell, operating system, and assistive technology used. Remove secrets and private paths from logs before sharing them.
