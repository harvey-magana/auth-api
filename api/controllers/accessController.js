
exports.allowIfLoggedin = (req, res, next) => {
  if (
    !req.user ||
    !Number.isSafeInteger(Number(req.user.id)) ||
    !req.user.role
  ) {
    return res.status(401).json({
      error: 'Authentication required.'
    });
  }

  return next();
};
