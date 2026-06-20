const {
  checkTimeWindow,
  sendPushNotification,
  build7DayNotification,
  buildOverdueNotification,
  getTaskData,
  saveTaskData
} = require('./notification-service');

const SCHEDULER_INTERVAL_MS = 60000; // Check every 60 seconds
let schedulerTimer = null;

/**
 * Calculate "today string" in America/Indianapolis timezone
 */
function getTodayStr() {
  const options = { timeZone: 'America/Indianapolis', year: 'numeric', month: '2-digit', day: '2-digit' };
  const parts = new Intl.DateTimeFormat('en-US', options).formatToParts(new Date());
  const get = (type) => parts.find(p => p.type === type).value.padStart(2, '0');
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Calculate how many days between two date strings (today minus dueDate)
 * Positive = overdue
 */
function daysBetween(today, due) {
  const t = new Date(today + 'T00:00:00');
  const d = new Date(due + 'T00:00:00');
  return Math.round((t - d) / 86400000);
}

/**
 * Main scheduler tick — runs every 60 seconds
 */
async function schedulerTick() {
  const data = getTaskData();
  if (!data || !data.actions || !Array.isArray(data.actions)) {
    return;
  }

  const today = getTodayStr();

  // Check time window once for this tick
  const window = checkTimeWindow();
  const withinWindow = window.sendNow;

  let changed = false;

  for (const task of data.actions) {
    // Compute nextDue if not set
    if (!task.nextDue) continue;

    const daysDiff = daysBetween(today, task.nextDue);

    // ── A. 7-Day Notification ──
    if (daysDiff === 7 && !task.notification_7day_sent && withinWindow) {
      const notif = build7DayNotification(task);
      await sendPushNotification(notif.title, notif.body, `hm-7day-${task.id}`);
      task.notification_7day_sent = true;
      changed = true;
      console.log(`[Scheduler] Sent 7-day notice for "${task.title}" (due ${task.nextDue})`);
    }

    // ── B & C. Overdue Notification ──
    if (daysDiff > 0) {
      // Task is overdue
      if (!task.notification_overdue_sent) {
        if (task.notification_overdue_pending) {
          // C. Pending — check if we can send now
          if (withinWindow) {
            const notif = buildOverdueNotification(task, task.nextDue);
            await sendPushNotification(notif.title, notif.body, `hm-overdue-${task.id}`);
            task.notification_overdue_sent = true;
            task.notification_overdue_pending = false;
            changed = true;
            console.log(`[Scheduler] Sent pending overdue for "${task.title}" (due ${task.nextDue})`);
          }
        } else {
          // B. Newly overdue — check window
          if (withinWindow) {
            const notif = buildOverdueNotification(task, task.nextDue);
            await sendPushNotification(notif.title, notif.body, `hm-overdue-${task.id}`);
            task.notification_overdue_sent = true;
            changed = true;
            console.log(`[Scheduler] Sent overdue for "${task.title}" (due ${task.nextDue})`);
          } else {
            // Outside window — mark pending
            task.notification_overdue_pending = true;
            changed = true;
            console.log(`[Scheduler] Marked pending overdue for "${task.title}" (due ${task.nextDue})`);
          }
        }
      }
    }
  }

  if (changed) {
    saveTaskData(data);
  }
}

/**
 * Start the scheduler
 */
function startScheduler() {
  if (schedulerTimer) {
    console.log('[Scheduler] Already running');
    return;
  }
  console.log(`[Scheduler] Starting (interval: ${SCHEDULER_INTERVAL_MS / 1000}s)`);
  // Run immediately, then on interval
  schedulerTick();
  schedulerTimer = setInterval(schedulerTick, SCHEDULER_INTERVAL_MS);
}

/**
 * Stop the scheduler (for clean shutdown)
 */
function stopScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
    console.log('[Scheduler] Stopped');
  }
}

module.exports = { startScheduler, stopScheduler };