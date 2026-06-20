const webpush = require('web-push');
const fs = require('fs');
const path = require('path');

const VAPID_KEYS_FILE = path.join(__dirname, 'vapid-keys.json');
const DATA_FILE = path.join(__dirname, 'data', 'data.json');

// VAPID Subject — used as contact info
const VAPID_SUBJECT = 'mailto:admin@dhofstra.com';

// Allowed notification window: 9:00 AM – 8:00 PM (server local time, America/Indianapolis)
const WINDOW_START_HOUR = 9;   // 9 AM
const WINDOW_END_HOUR = 20;    // 8 PM

// Initialize VAPID keys — generate if not present
function initVapidKeys() {
  let keys;
  if (fs.existsSync(VAPID_KEYS_FILE)) {
    const raw = fs.readFileSync(VAPID_KEYS_FILE, 'utf-8');
    keys = JSON.parse(raw);
  } else {
    console.log('[PushNotify] Generating VAPID keys...');
    keys = webpush.generateVAPIDKeys();
    fs.writeFileSync(VAPID_KEYS_FILE, JSON.stringify(keys, null, 2), 'utf-8');
    console.log('[PushNotify] VAPID keys saved to vapid-keys.json');
  }
  webpush.setVapidDetails(VAPID_SUBJECT, keys.publicKey, keys.privateKey);
  return keys;
}

// Get all subscriptions from data.json
function getSubscriptions() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const data = JSON.parse(raw);
    return data.subscriptions || [];
  } catch (err) {
    return [];
  }
}

// Save subscriptions array back to data.json
function setSubscriptions(subscriptions) {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const data = JSON.parse(raw);
    data.subscriptions = subscriptions;
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('[PushNotify] Failed to save subscriptions:', err.message);
    return false;
  }
}

/**
 * Check if the current time is within the allowed notification window (9AM–8PM)
 * Uses America/Indianapolis timezone
 * Returns: { sendNow: boolean, nextWindow: Date (if sendNow=false) }
 */
function checkTimeWindow() {
  const now = new Date();
  const options = { timeZone: 'America/Indianapolis', hour: 'numeric', hour12: false };
  const hourStr = new Intl.DateTimeFormat('en-US', options).format(now);
  const hour = parseInt(hourStr, 10);

  if (hour >= WINDOW_START_HOUR && hour < WINDOW_END_HOUR) {
    return { sendNow: true, nextWindow: null };
  }

  // Calculate next 9:00 AM
  const next = new Date(now);
  if (hour < WINDOW_START_HOUR) {
    // Before 9 AM today — schedule for 9 AM today
    next.setHours(WINDOW_START_HOUR, 0, 0, 0);
  } else {
    // After 8 PM — schedule for 9 AM tomorrow
    next.setDate(next.getDate() + 1);
    next.setHours(WINDOW_START_HOUR, 0, 0, 0);
  }

  return { sendNow: false, nextWindow: next };
}

/**
 * Send a push notification to all active subscriptions
 * Returns: { successCount, failCount }
 */
async function sendPushNotification(title, body, tag = 'home-maintenance') {
  const subscriptions = getSubscriptions();
  if (subscriptions.length === 0) {
    return { successCount: 0, failCount: 0 };
  }

  const payload = JSON.stringify({
    title,
    body,
    tag,
    icon: '/HomeMaintenance/android-chrome-192x192.png',
    badge: '/HomeMaintenance/favicon-96x96.png',
    data: { url: '/HomeMaintenance/' }
  });

  let successCount = 0;
  let failCount = 0;
  const invalidSubs = [];

  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification(sub, payload);
      successCount++;
    } catch (err) {
      failCount++;
      // If subscription is expired/invalid (410 Gone or 404 Not Found), remove it
      if (err.statusCode === 410 || err.statusCode === 404) {
        console.log('[PushNotify] Removing invalid subscription:', err.message);
        invalidSubs.push(sub);
      } else {
        console.error('[PushNotify] Send error:', err.statusCode, err.message);
      }
    }
  }

  // Remove invalid subscriptions
  if (invalidSubs.length > 0) {
    const remaining = subscriptions.filter(s => !invalidSubs.includes(s));
    setSubscriptions(remaining);
  }

  return { successCount, failCount };
}

/**
 * Build notification content for tasks
 */
function build7DayNotification(task) {
  return {
    title: '🔔 Home Maintenance Reminder',
    body: `Reminder: ${task.title} is due in 7 days.`
  };
}

function buildOverdueNotification(task, dueDateStr) {
  const fmt = formatDate(dueDateStr);
  return {
    title: '⚠ Home Maintenance Overdue',
    body: `Overdue: ${task.title} was due on ${fmt}.`
  };
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  const dt = new Date(+y, +m - 1, +d);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Load data.json, process all tasks for notifications
 * Returns: { sevenDaySent: number, overdueSent: number, pendingProcessed: number }
 */
function getTaskData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    return null;
  }
}

function saveTaskData(data) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('[PushNotify] Failed to save task data:', err.message);
    return false;
  }
}

module.exports = {
  initVapidKeys,
  getSubscriptions,
  setSubscriptions,
  checkTimeWindow,
  sendPushNotification,
  build7DayNotification,
  buildOverdueNotification,
  getTaskData,
  saveTaskData
};