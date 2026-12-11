
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const AVATAR_DIR = path.resolve(
  process.env.AVATAR_UPLOAD_DIR ||
  (
    process.env.NODE_ENV === 'testing'
      ? path.join(os.tmpdir(), 'auth-api-avatar-tests', String(process.pid))
      : path.join(os.homedir(), '.auth-api', 'avatars')
  )
);

function isSafeAvatarName(name) {
  return typeof name === 'string' &&
    /^[a-f0-9]{32}\.jpg$/.test(name);
}

function storedAvatarName(value) {
  const name = Buffer.isBuffer(value)
    ? value.toString('utf8')
    : value;

  return isSafeAvatarName(name) ? name : null;
}

function avatarPath(name) {
  if (!isSafeAvatarName(name)) {
    throw new Error('Invalid avatar filename');
  }

  return path.join(AVATAR_DIR, name);
}

async function saveAvatar(buffer) {
  await fs.mkdir(AVATAR_DIR, {
    recursive: true,
    mode: 0o700
  });

  const name = crypto.randomBytes(16).toString('hex') + '.jpg';

  await fs.writeFile(avatarPath(name), buffer, {
    flag: 'wx',
    mode: 0o600
  });

  return name;
}

async function removeAvatar(name) {
  if (!isSafeAvatarName(name)) {
    return false;
  }

  try {
    await fs.unlink(avatarPath(name));
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return false;
    }

    throw error;
  }
}

module.exports = {
  AVATAR_DIR,
  avatarPath,
  storedAvatarName,
  saveAvatar,
  removeAvatar
};
