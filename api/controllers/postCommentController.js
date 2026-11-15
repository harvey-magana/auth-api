
const postComment = require('../models/postCommentModel');
const { roles } = require('../utils/roles');

exports.getPostComments = async (req, res, next) => {
  try {
    const rawId = req.params.id;

    if (!/^[1-9]\d*$/.test(rawId)) {
      return res.status(400).json({
        message: 'Invalid user ID'
      });
    }

    const userId = Number(rawId);

    if (!Number.isSafeInteger(userId)) {
      return res.status(400).json({
        message: 'Invalid user ID'
      });
    }

    const role = req.user?.role;

    if (
      !['reader', 'moderator', 'editor', 'admin'].includes(role) ||
      !roles.can(role).readAny('comment').granted
    ) {
      return res.status(403).json({
        message: 'Forbidden'
      });
    }

    const comments = await postComment.findPostComments(userId);

    return res.status(200).json(comments);
  } catch (error) {
    return next(error);
  }
};
