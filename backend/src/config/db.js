const mongoose = require('mongoose');

async function connectDB(uri = process.env.MONGODB_URI) {
  if (!uri) {
    throw new Error('MONGODB_URI is required to connect to the database');
  }

  return mongoose.connect(uri);
}

async function disconnectDB() {
  return mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };
