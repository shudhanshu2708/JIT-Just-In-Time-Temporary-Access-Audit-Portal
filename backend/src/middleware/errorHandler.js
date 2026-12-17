const mongoose = require('mongoose');

function errorHandler(err, req, res, next) {
  if (
    err instanceof SyntaxError &&
    (err.status === 400 || err.type === 'entity.parse.failed')
  ) {
    return res.status(400).json({ error: 'Malformed JSON body' });
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((fieldError) => ({
      field: fieldError.path,
      message: fieldError.message,
    }));

    return res.status(400).json({ error: err.message, details });
  }

  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({ error: 'Invalid ID format' });
  }

  if (err.code === 11000) {
    return res.status(409).json({ error: 'Duplicate key error' });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error(err);
  }

  return res
    .status(statusCode)
    .json({ error: 'Internal server error' });
}

module.exports = { errorHandler };
