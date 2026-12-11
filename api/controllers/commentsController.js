
const Comments = require('../models/commentsModel');
const Posts = require('../models/postsModel');
const { roles } = require('../utils/roles');

function parseId(value) {
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text)) return null;

  const id = Number(text);
  return Number.isSafeInteger(id) ? id : null;
}

function permitted(user, action, ownerId) {
  if (!['reader', 'moderator', 'editor', 'admin']
    .includes(user?.role)) return false;

  const grants = roles.can(user.role);
  const isOwner = Number(user.id) === Number(ownerId);

  return (
    (isOwner && grants[`${action}Own`]('comment').granted) ||
    grants[`${action}Any`]('comment').granted
  );
}

exports.getAllComments = async (req, res, next) => {
  try {
    const comments = await Comments.find();
    return res.status(200).json(comments);
  } catch (error) {
    return next(error);
  }
};

exports.getCommentById = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ message: 'Invalid comment ID' });
    }

    const comment = await Comments.findById(id);

    if (!comment) {
      return res.status(404).json({ message: 'Comment not found' });
    }

    if (!permitted(req.user, 'read', comment.user_id)) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    return res.status(200).json(comment);
  } catch (error) {
    return next(error);
  }
};

exports.createComment = async (req, res, next) => {
  try {
    const authorId = parseId(req.params.id);
    const postId = parseId(req.body.post_id);

    if (!authorId || !postId) {
      return res.status(400).json({
        message: 'Valid user ID and post ID required'
      });
    }

    if (authorId !== Number(req.user.id)) {
      return res.status(403).json({
        message: 'Cannot create a comment for another user'
      });
    }

    if (!permitted(req.user, 'create', authorId)) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    if (
      typeof req.body.body !== 'string' ||
      !req.body.body.trim() ||
      req.body.body.length > 255
    ) {
      return res.status(400).json({
        message: 'Valid comment body required'
      });
    }

    const post = await Posts.findById(postId);

    if (!post) {
      return res.status(404).json({ message: 'Post not found' });
    }

    const comment = await Comments.add({
      user_id: Number(req.user.id),
      post_id: postId,
      body: req.body.body
    });

    return res.status(201).json(comment);
  } catch (error) {
    return next(error);
  }
};

exports.updateComment = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ message: 'Invalid comment ID' });
    }

    const existingComment = await Comments.findById(id);

    if (!existingComment) {
      return res.status(404).json({ message: 'Comment not found' });
    }

    if (!permitted(req.user, 'update', existingComment.user_id)) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    if (
      typeof req.body.body !== 'string' ||
      !req.body.body.trim() ||
      req.body.body.length > 255
    ) {
      return res.status(400).json({
        message: 'Valid comment body required'
      });
    }

    const [updated] = await Comments.update(id, {
      body: req.body.body
    });

    if (!updated) {
      return res.status(404).json({ message: 'Comment not found' });
    }

    return res.status(200).json({
      message: 'Comment updated',
      comment: updated
    });
  } catch (error) {
    return next(error);
  }
};

exports.deleteComment = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ message: 'Invalid comment ID' });
    }

    const existingComment = await Comments.findById(id);

    if (!existingComment) {
      return res.status(404).json({ message: 'Comment not found' });
    }

    if (!permitted(req.user, 'delete', existingComment.user_id)) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    const deleted = await Comments.remove(id);

    if (!deleted) {
      return res.status(404).json({ message: 'Comment not found' });
    }

    return res.status(200).json({
      message: 'Post comment deleted successfully',
      post: id
    });
  } catch (error) {
    return next(error);
  }
};
