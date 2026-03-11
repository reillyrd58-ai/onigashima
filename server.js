const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const WebSocket = require('ws');

const app = express();
app.use(cors());
app.use(express.json());

// Placeholder middlewares
const auth = (req, res, next) => next();

// Endpoints
app.post('/register', (req, res) => {
  res.send('Register user');
});

app.post('/login', (req, res) => {
  res.send('Login user');
});

app.post('/devices/register', (req, res) => {
  res.send('Register device');
});

app.get('/devices/:id', (req, res) => {
  res.send(`Get device info for ${req.params.id}`);
});

app.post('/messages/send', (req, res) => {
  res.send('Send message');
});

app.get('/messages/:device_id', (req, res) => {
  res.send(`Retrieve messages for device ${req.params.device_id}`);
});

app.post('/devices/:id/verify-pairing', (req, res) => {
  res.send(`Verify pairing for device ${req.params.id}`);
});

app.get('/health', (req, res) => {
  res.send('Healthy');
});

// WebSocket server
const wss = new WebSocket.Server({ noServer: true });

wss.on('connection', (ws) => {
  ws.on('message', (message) => {
    console.log(`Received message => ${message}`);
  });
  ws.send('Hello! Message From Server!!');
});

app.listen(3000, () => {
  console.log('Server running on port 3000');
});