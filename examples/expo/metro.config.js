const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

// The example resolves @applicaudia/inkbridge BY NAME through the workspace
// dependency (never a path alias into src/). Metro watches the workspace root
// so the linked workspace package rebuilds on edit.
const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

module.exports = config;
