// `$${VAR}` (escape) | `${VAR}` / `${VAR:-default}`
export const ENV_REFERENCE = /\$\$\{([^}]*)\}|\$\{([^}]+)\}/g;
