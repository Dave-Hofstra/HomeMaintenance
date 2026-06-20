const express = require('express');
const fs = require('fs');
const path = require('path');

const { initVapidKeys, getSubscriptions, setSubscriptions } = require('./notification-service');
const { startScheduler } = require('./scheduler');

const app = express();
const PORT = process.env.PORT || 3004;
const DATA_FILE = path.join(__dirname, 'data', 'data.json');

app.use(express.json({ limit: '1mb' }));

// CORS — allow requests from dhofstra.com
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', 'https://dhofstra.com');
  res.header('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS, DELETE');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Serve service worker from root of HomeMaintenance
const SW_PATH = path.join(__dirname, '..', 'sw.js');
app.get('/HomeMaintenance/sw.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Service-Worker-Allowed', '/HomeMaintenance/');
  res.sendFile(SW_PATH);
});

// Serve VAPID public key so frontend can subscribe
app.get('/api/homemaintenance/push/vapid-public-key', (req, res) => {
  try {
    const keysRaw = fs.readFileSync(path.join(__dirname, 'vapid-keys.json'), 'utf-8');
    const keys = JSON.parse(keysRaw);
    res.json({ publicKey: keys.publicKey });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/homemaintenance/push/subscribe — save a push subscription
app.post('/api/homemaintenance/push/subscribe', (req, res) => {
  try {
    const sub = req.body;
    if (!sub || !sub.endpoint) {
      return res.status(400).json({ success: false, error: 'Invalid subscription' });
    }
    const subs = getSubscriptions();
    // Deduplicate by endpoint
    const exists = subs.find(s => s.endpoint === sub.endpoint);
    if (!exists) {
      subs.push(sub);
      setSubscriptions(subs);
      console.log('[PushSubscribe] New subscription added, total:', subs.length);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/homemaintenance/push/subscriptions — list subscription endpoints (for debugging)
app.get('/api/homemaintenance/push/subscriptions', (req, res) => {
  try {
    const subs = getSubscriptions();
    res.json({ success: true, count: subs.length, subscriptions: subs.map(s => ({ endpoint: s.endpoint })) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/homemaintenance/data — load the full schedule
app.get('/api/homemaintenance/data', (req, res) => {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const data = JSON.parse(raw);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/homemaintenance/data — save the full schedule
app.put('/api/homemaintenance/data', (req, res) => {
  try {
    const newData = req.body;
    if (!newData || !newData.actions) {
      return res.status(400).json({ success: false, error: 'Invalid data format' });
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(newData, null, 2), 'utf-8');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/homemaintenance/today — server date for timezone-consistent "today"
app.get('/api/homemaintenance/today', (req, res) => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  res.json({ today: `${y}-${m}-${d}` });
});

app.listen(PORT, () => {
  console.log(`HomeMaintenance API server running on port ${PORT}`);
  // Initialize VAPID keys (generate on first boot)
  try {
    const keys = initVapidKeys();
    console.log('[Server] VAPID keys ready');
  } catch (err) {
    console.error('[Server] VAPID init failed:', err.message);
  }
  // Start push notification scheduler
  startScheduler();
});
