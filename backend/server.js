require('dotenv/config');

const app = require('./src/app');
const { connectDB } = require('./src/config/db');
const { seedResources } = require('./src/config/seed');

const port = process.env.PORT || 5000;

async function startServer() {
  await connectDB();
  await seedResources();

  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      console.log(`JIT access portal API listening on port ${port}`);
      resolve(server);
    });
    server.once('error', reject);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JIT access portal API:', err);
  process.exit(1);
});
