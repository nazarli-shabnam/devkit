const { execSync } = require('node:child_process');

module.exports = async function buildBeforeTests(globalConfig) {
  execSync('npm run build', {
    cwd: globalConfig.rootDir,
    stdio: 'inherit',
  });
};
