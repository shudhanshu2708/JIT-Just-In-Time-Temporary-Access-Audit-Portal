const cors = require('cors');
const express = require('express');
const { attachActor } = require('./middleware/actor');
const { errorHandler } = require('./middleware/errorHandler');
const resourceRoutes = require('./routes/resourceRoutes');
const requestRoutes = require('./routes/requestRoutes');

const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  })
);
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'jit-access-portal-api' });
});

app.use('/api', attachActor);
app.use('/api/resources', resourceRoutes);
app.use('/api/requests', requestRoutes);

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});
app.use(errorHandler);

module.exports = app;
