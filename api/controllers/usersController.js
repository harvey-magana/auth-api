const Users = require('../models/usersModel');
const { roles } = require('../utils/roles');
// additiona imports from refactor effort
const sharp = require('sharp');


const fs = require('node:fs/promises');

const {
  avatarPath,
  storedAvatarName,
  saveAvatar,
  removeAvatar
} = require('../utils/avatarStorage');


// recommended improvement start

function parseUserId(value) {
  const text = String(value);

  if (!/^[1-9]\d*$/.test(text)) {
    return null;
  }

  const id = Number(text);
  return Number.isSafeInteger(id) ? id : null;
}

function hasProfilePermission(actor, target, action) {
  const validRoles = ['reader', 'moderator', 'editor', 'admin'];

  if (!actor || !validRoles.includes(actor.role)) {
    return false;
  }

  const permission = roles.can(actor.role);
  const isOwner = Number(actor.id) === Number(target.id);

  return (
    (isOwner && permission[`${action}Own`]('profile').granted) ||
    permission[`${action}Any`]('profile').granted
  );
}
// recommended improvement end


exports.getAllUsers = async (req, res, next) => {
	try {
		const users = await Users.find();
		res.status(200).json({data: users});
	} catch (error) {
		next(error.message);
	}
};


exports.updateUser = async (req, res, next) => {
  try {
    const id = parseUserId(req.params.id);

    if (!id) {
      return res.status(400).json({
        message: 'Invalid user ID'
      });
    }

    const [target] = await Users.findById(id);

    if (!target) {
      return res.status(404).json({
        message: 'User not found'
      });
    }

    const isOwner = Number(req.user.id) === id;

    // Protect privileged accounts from cross-user edits.
    if (target.role === 'admin' && !isOwner) {
      return res.status(403).json({
        message: 'Administrator profiles are protected'
      });
    }

    if (!hasProfilePermission(req.user, target, 'update')) {
      return res.status(403).json({
        message: 'Forbidden'
      });
    }

    // Email is the only editable profile field for now.
    if (
      !req.body ||
      typeof req.body !== 'object' ||
      Array.isArray(req.body) ||
      Object.keys(req.body).length !== 1 ||
      !Object.prototype.hasOwnProperty.call(req.body, 'email')
    ) {
      return res.status(400).json({
        message: 'Only email updates are permitted'
      });
    }

    if (typeof req.body.email !== 'string') {
      return res.status(400).json({
        message: 'Invalid email address'
      });
    }

    const email = req.body.email.trim();

    if (
      email.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return res.status(400).json({
        message: 'Invalid email address'
      });
    }

    const updated = await Users.update(
      id,
      { email },
      target.role
    );

    if (!updated) {
      return res.status(409).json({
        message: 'User changed during the request. Retry.'
      });
    }

    // Preserve the current API success status.
    return res.status(201).json({
      data: updated,
      message: 'User has been updated'
    });
  } catch (error) {
    if (
      error.code === '23505' ||
      error.code?.startsWith('SQLITE_CONSTRAINT')
    ) {
      return res.status(409).json({
        message: 'Email address is already in use'
      });
    }

    return next(error);
  }
};

// new deleteUser function start

exports.deleteUser = async (req, res, next) => {
  try {
    const id = parseUserId(req.params.id);

    if (!id) {
      return res.status(400).json({
        message: 'Invalid user ID'
      });
    }

    const [target] = await Users.findById(id);

    if (!target) {
      return res.status(404).json({
        message: 'User not found'
      });
    }

    if (target.role === 'admin') {
      return res.status(403).json({
        message: 'Administrator accounts cannot be deleted here'
      });
    }

    if (!hasProfilePermission(req.user, target, 'delete')) {
      return res.status(403).json({
        message: 'Forbidden'
      });
    }

    // Only managed filenames are eligible for cleanup.
    // Never delete an arbitrary legacy filesystem path.
    const previousAvatar = storedAvatarName(target.image_path);

    // new deleted function
    const deleted = await Users.remove(
      id,
      target.role,
      target.image_path
    );

    if (!deleted) {
      return res.status(409).json({
        message: 'User changed during the request. Retry.'
      });
    }

    let cleanupPending = false;

    if (previousAvatar) {
      try {
        await removeAvatar(previousAvatar);
      } catch (error) {
        cleanupPending = true;
        console.error('Account avatar cleanup failed:', error);
      }
    }

    return res.status(200).json({
      message: 'The user has been deleted',
      data: null,
      ...(cleanupPending ? { cleanupPending: true } : {})
    });
  } catch (error) {
    return next(error);
  }
};


// recommended improvement start

exports.getOneUser = async (req, res, next) => {
  try {
    const id = parseUserId(req.params.id);

    if (!id) {
      return res.status(400).json({
        message: 'Invalid user ID'
      });
    }

    const [user] = await Users.findById(id);

    if (!user) {
      return res.status(404).json({
        message: 'User not found'
      });
    }

    if (!hasProfilePermission(req.user, user, 'read')) {
      return res.status(403).json({
        message: 'Forbidden'
      });
    }

    return res.status(200).json({
      data: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    return next(error);
  }
};

// recommended improvement end
// new uploaadImage function start

exports.uploadImage = async (req, res, next) => {
  const id = parseUserId(req.params.id);

  if (!id) {
    return res.status(400).json({
      message: 'Invalid user ID'
    });
  }

  if (Number(req.user.id) !== id) {
    return res.status(403).json({
      message: 'Cannot modify another user avatar'
    });
  }

  let savedName = null;
  let committed = false;

  try {
    const [user] = await Users.findById(id);

    if (!user) {
      return res.status(404).json({
        message: 'User not found'
      });
    }

    if (
      !['reader', 'moderator', 'editor', 'admin']
        .includes(req.user.role) ||
      !roles.can(req.user.role)
        .updateOwn('avatar').granted
    ) {
      return res.status(403).json({
        message: 'Forbidden'
      });
    }

    if (
      !req.files ||
      Object.keys(req.files).length !== 1 ||
      !req.files.avatar ||
      Array.isArray(req.files.avatar)
    ) {
      return res.status(400).json({
        message: 'Exactly one avatar file is required'
      });
    }

    const file = req.files.avatar;
    const maxBytes = 2 * 1024 * 1024;

    if (
      !Buffer.isBuffer(file.data) ||
      file.data.length === 0 ||
      file.data.length > maxBytes
    ) {
      return res.status(413).json({
        message: 'Avatar must be 2 MB or smaller'
      });
    }

    let processedImage;

    try {
      const image = sharp(file.data, {
        limitInputPixels: 20_000_000,
        failOn: 'error'
      });

      const metadata = await image.metadata();

      if (
        !['jpeg', 'png'].includes(metadata.format) ||
        !metadata.width ||
        !metadata.height
      ) {
        return res.status(422).json({
          message: 'Only valid JPEG or PNG images are allowed'
        });
      }

      processedImage = await image
        .rotate()
        .resize({
          width: 256,
          height: 256,
          fit: 'inside',
          withoutEnlargement: true
        })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 82 })
        .toBuffer();
    } catch {
      return res.status(422).json({
        message: 'Invalid or unreadable image'
      });
    }

    savedName = await saveAvatar(processedImage);

    const updated = await Users.swapAvatar({
      id,
      expectedRole: user.role,
      expectedImage: user.image_path,
      newName: savedName
    });

    if (!updated) {
      return res.status(409).json({
        message: 'Avatar or account changed during upload'
      });
    }

    committed = true;

    // The database now references the replacement image.
    // An old managed file can be safely removed.
    const previousName = storedAvatarName(user.image_path);

    if (previousName) {
      try {
        await removeAvatar(previousName);
      } catch (error) {
        // Leave the new valid reference intact.
        // The orphaned old file requires cleanup.
        console.error('Old avatar cleanup failed:', error);
      }
    }

    return res.status(200).json({
      message: 'Avatar saved successfully',
      contentType: 'image/jpeg'
    });
  } catch (error) {
    return next(error);
  } finally {
    // Remove a newly written file if the database
    // update failed or the request was rejected.
    if (savedName && !committed) {
      try {
        await removeAvatar(savedName);
      } catch (error) {
        console.error('Avatar rollback cleanup failed:', error);
      }
    }
  }
};

// new uploadImage function end

// new getUserImage function start

exports.getUserImage = async (req, res, next) => {
  try {
    const id = parseUserId(req.params.id);

    if (!id) {
      return res.status(400).json({
        message: 'Invalid user ID'
      });
    }

    const role = req.user?.role;

    if (
      !['reader', 'moderator', 'editor', 'admin']
        .includes(role) ||
      !roles.can(role).readAny('avatar').granted
    ) {
      return res.status(403).json({
        message: 'Forbidden'
      });
    }

    const [user] = await Users.findById(id);

    if (!user) {
      return res.status(404).json({
        message: 'User not found'
      });
    }

    const name = storedAvatarName(user.image_path);

    // Includes missing avatars and legacy unsafe paths.
    if (!name) {
      return res.status(404).json({
        message: 'Avatar not found'
      });
    }

    let image;

    try {
      image = await fs.readFile(avatarPath(name));
    } catch (error) {
      if (error.code === 'ENOENT') {
        return res.status(404).json({
          message: 'Avatar not found'
        });
      }

      throw error;
    }

    res.set('Cache-Control', 'private, no-store');
    return res.status(200)
      .type('jpeg')
      .send(image);
  } catch (error) {
    return next(error);
  }
};

// new getUserImage function end

// new deleteImage function start

exports.deleteImage = async (req, res, next) => {
  try {
    const id = parseUserId(req.params.id);

    if (!id) {
      return res.status(400).json({
        message: 'Invalid user ID'
      });
    }

    if (Number(req.user.id) !== id) {
      return res.status(403).json({
        message: 'Cannot delete another user avatar'
      });
    }

    const [user] = await Users.findById(id);

    if (!user) {
      return res.status(404).json({
        message: 'User not found'
      });
    }

    if (
      !['reader', 'moderator', 'editor', 'admin']
        .includes(req.user.role) ||
      !roles.can(req.user.role)
        .deleteOwn('avatar').granted
    ) {
      return res.status(403).json({
        message: 'Forbidden'
      });
    }

    if (user.image_path == null) {
      return res.status(404).json({
        message: 'Avatar not found'
      });
    }

    const cleared = await Users.swapAvatar({
      id,
      expectedRole: user.role,
      expectedImage: user.image_path,
      newName: null
    });

    if (!cleared) {
      return res.status(409).json({
        message: 'Avatar changed during deletion'
      });
    }

    const name = storedAvatarName(user.image_path);

    if (name) {
      try {
        await removeAvatar(name);
      } catch (error) {
        console.error('Avatar deletion cleanup failed:', error);

        return res.status(200).json({
          message: 'Avatar reference cleared',
          cleanupPending: true
        });
      }
    }

    return res.status(200).json({
      message: 'Avatar deleted successfully'
    });
  } catch (error) {
    return next(error);
  }
};

// recommended improvement start

const ROLE_TRANSITIONS = Object.freeze({
  upgrade: Object.freeze({
    reader: 'moderator',
    moderator: 'editor'
  }),
  downgrade: Object.freeze({
    editor: 'moderator',
    moderator: 'reader'
  })
});

async function changeUserRole(req, res, next, direction) {
  try {
    const rawTargetId = req.params.id;
    const targetId = Number(rawTargetId);
    const actorId = Number(req.user?.id);

    if (
      !/^[1-9]\d*$/.test(rawTargetId) ||
      !Number.isSafeInteger(targetId)
    ) {
      return res.status(400).json({
        message: 'Invalid user ID'
      });
    }

    if (!Number.isSafeInteger(actorId) || actorId < 1) {
      return res.status(401).json({
        message: 'Invalid authenticated user'
      });
    }

    // Recheck the caller against current database state.
    const [actor] = await Users.findById(actorId);

    if (!actor) {
      return res.status(401).json({
        message: 'Authenticated user no longer exists'
      });
    }

    if (actor.role !== 'admin') {
      return res.status(403).json({
        message: 'Administrator privileges required'
      });
    }

    // Administrators cannot alter their own role.
    if (actorId === targetId) {
      return res.status(403).json({
        message: 'Cannot change your own role'
      });
    }

    const [target] = await Users.findById(targetId);

    if (!target) {
      return res.status(404).json({
        message: 'Target user not found'
      });
    }

    // Administrators cannot modify other administrators.
    if (target.role === 'admin') {
      return res.status(403).json({
        message: 'Administrator roles cannot be changed here'
      });
    }

    // Client-supplied role values are never trusted.
    const nextRole = ROLE_TRANSITIONS[direction][target.role];

    if (!nextRole) {
      return res.status(409).json({
        message: 'No valid role transition is available'
      });
    }

    const updatedUser = await Users.updateRole(
      targetId,
      target.role,
      nextRole
    );

    if (!updatedUser) {
      return res.status(409).json({
        message: 'Role changed during the request. Retry.'
      });
    }

    return res.status(200).json({
      message: 'User role updated successfully',
      data: updatedUser
    });
  } catch (error) {
    return next(error);
  }
}

exports.upgradeUser = (req, res, next) => {
  return changeUserRole(req, res, next, 'upgrade');
};

exports.downgradeUser = (req, res, next) => {
  return changeUserRole(req, res, next, 'downgrade');
};

