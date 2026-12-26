
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

async function createAvatarMaintenanceReport({
  reportDir,
  avatarDir
} = {}) {
  if (
    !reportDir ||
    !avatarDir ||
    !path.isAbsolute(reportDir) ||
    !path.isAbsolute(avatarDir)
  ) {
    throw new Error(
      'Explicit absolute report and avatar directories are required'
    );
  }

  const directory = path.resolve(reportDir);
  const storage = path.resolve(avatarDir);
  const relative = path.relative(storage, directory);

  if (
    directory === path.parse(directory).root ||
    relative === '' ||
    (
      relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative)
    )
  ) {
    throw new Error(
      'Report directory must be outside avatar storage'
    );
  }

  const stats = await fs.lstat(directory);

  if (
    !stats.isDirectory() ||
    stats.isSymbolicLink()
  ) {
    throw new Error(
      'Report storage must be a real directory'
    );
  }

  if ((stats.mode & 0o022) !== 0) {
    throw new Error(
      'Report directory permissions are unsafe'
    );
  }

  // Resolve parent-directory symlinks before accepting
  // the report destination.
  const realDirectory = await fs.realpath(directory);
  const realStorage = await fs.realpath(storage);

  const realRelative = path.relative(
    realStorage,
    realDirectory
  );

  if (
    realRelative === '' ||
    (
      realRelative !== '..' &&
      !realRelative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(realRelative)
    )
  ) {
    throw new Error(
      'Report directory must be outside avatar storage'
    );
  }

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, '-');

  const filename = path.join(
    directory,
    `avatar-cleanup-${timestamp}-${crypto.randomUUID()}.jsonl`
  );

  // Exclusive creation prevents overwriting an existing report.
  const handle = await fs.open(filename, 'wx', 0o600);

  let closed = false;

  return {
    filename,

    async record(event, details = {}) {
      if (closed) {
        throw new Error('Maintenance report is closed');
      }

      if (typeof event !== 'string' || !event) {
        throw new Error('A report event name is required');
      }

      const entry = {
        timestamp: new Date().toISOString(),
        event,
        details
      };

      await handle.writeFile(
        JSON.stringify(entry) + '\n',
        'utf8'
      );

      await handle.sync();
    },

    async close() {
      if (!closed) {
        closed = true;
        await handle.close();
      }
    }
  };
}

module.exports = {
  createAvatarMaintenanceReport
};
