const fs = require('node:fs/promises');
const path = require('node:path');

// Builder inherits the developer's umask and copies writable source directories.
// Published executable resources must not retain group/other write permissions.
async function protectLinuxTree(directory) {
  const entry = await fs.lstat(directory);
  if (entry.isSymbolicLink()) return;
  if (!entry.isDirectory() && !entry.isFile()) {
    throw new Error('Unsupported packaged filesystem entry: ' + directory);
  }
  await fs.chmod(directory, (entry.mode & 0o777) & ~0o022);
  if (entry.isDirectory()) {
    for (const name of await fs.readdir(directory)) {
      await protectLinuxTree(path.join(directory, name));
    }
  }
}

module.exports = async context => {
  if (context.electronPlatformName === 'linux') {
    await protectLinuxTree(context.appOutDir);
  }
};
module.exports.protectLinuxTree = protectLinuxTree;
