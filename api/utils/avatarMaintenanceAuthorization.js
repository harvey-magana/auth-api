
'use strict';

const readline = require('node:readline/promises');

async function requireInteractiveAvatarCleanupAuthorization({
  input = process.stdin,
  output = process.stdout
} = {}) {
  if (!input.isTTY || !output.isTTY) {
    throw new Error(
      'Destructive cleanup requires an interactive terminal'
    );
  }

  const rl = readline.createInterface({
    input,
    output
  });

  const confirmations = [
    {
      prompt:
        'Confirm all avatar-writing processes are stopped. ' +
        'Type OFFLINE: ',
      expected: 'OFFLINE'
    },
    {
      prompt:
        'Confirm database and avatar backups are verified. ' +
        'Type BACKUPS VERIFIED: ',
      expected: 'BACKUPS VERIFIED'
    },
    {
      prompt:
        'Authorize deletion of eligible orphan avatars. ' +
        'Type DELETE ORPHAN AVATARS: ',
      expected: 'DELETE ORPHAN AVATARS'
    }
  ];

  try {
    for (const confirmation of confirmations) {
      const answer = await rl.question(
        confirmation.prompt
      );

      if (answer.trim() !== confirmation.expected) {
        throw new Error(
          'Avatar cleanup authorization cancelled'
        );
      }
    }

    return true;
  } finally {
    rl.close();
  }
}

module.exports = {
  requireInteractiveAvatarCleanupAuthorization
};
