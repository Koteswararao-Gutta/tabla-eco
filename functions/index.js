// Tabla server code (Firebase Cloud Functions). Deployed by .github/workflows/functions.yml.
import Anthropic from '@anthropic-ai/sdk';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getFunctions } from 'firebase-admin/functions';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onTaskDispatched } from 'firebase-functions/v2/tasks';
import {
  ALL_TRIES, afterWrong, appName, cleanName, CODE_RE, CODE_RULE, codeMatches, DEVICE_TRIES, deviceModel, hashCode, MAX_DEVICES,
  mayManage, SEEN_EVERY_MS, shortId, staleDevices, triesLeft, waitMinutes,
} from './devices.js';
import { BUDGET_TOPIC, budgetCheck, readBudget } from './budget.js';
import { boardAlertFor, boardUsageDoc, checkBoard, checkCheckRequest, checkLayoutRequest, DAILY_LIMIT as BOARD_LIMIT, layoutBoard } from './boards.js';
import { editAlertFor, kitchenEdit } from './edits.js';
import { kitchenCheck } from './kitchenWatch.js';
import { checkRequest, LIMIT_REACHED, menuNames, readError, readOrderPhoto, takeDailyRead, UNREADABLE, UNREADABLE_TEXT } from './readOrder.js';
import { alertFor, chunks, deadTokens, onRing, planReminder, sendShouldRetry, shouldSchedule, TIME_ZONE } from './reminders.js';
import { isBooked, onResRing, planResReminder, resAlertFor, shouldScheduleRes } from './reservations.js';
import { restaurantDay, SUMMARY_WINDOW_MS, summaryFor, todaysOrders } from './summary.js';
import { MAX_PHOTO_BYTES, MENU_LINK, nextStatus, PHOTO_TYPES, photoUrlFor, readReport } from './toastMenu.js';

initializeApp();
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');

/** Manager app: "Scan paper order" and "Paste message". Takes a photo or a pasted message, returns the order form's fields. Never saves anything. */
export const readOrder = onCall(
  { secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 60, memory: '256MiB', maxInstances: 3 },
  async (req) => {
    await mustBeAllowed(req);
    const problem = checkRequest(req.data);
    if (problem) throw new HttpsError('invalid-argument', problem);
    // At most DAILY_LIMIT reads a day (restaurant time), so a stuck button or a leaked link can't run up the bill.
    // If the counter itself can't be reached, the read still goes ahead (logged).
    const allowed = await takeDailyRead(getFirestore(), Date.now()).catch((e) => {
      logger.error('readOrder: daily counter failed', e);
      return true;
    });
    if (!allowed) {
      logger.warn('readOrder: daily limit reached');
      throw new HttpsError('resource-exhausted', LIMIT_REACHED);
    }
    try {
      const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 2 });
      // The menu's dish names, so items come back with the same names the order form picks from.
      // Without it (no menu saved yet, or a read error) items come back as written.
      const menu = await getFirestore()
        .doc('toastMenu/current')
        .get()
        .then((s) => menuNames(s.data()), () => []);
      return await readOrderPhoto(client, req.data, menu);
    } catch (e) {
      const kind = readError(e);
      if (kind === 'setup') logger.error(`readOrder: the request was refused, check the model and settings: ${e?.message ?? e}`, e);
      else logger.error('readOrder failed', e);
      if (kind === 'unreadable') throw new HttpsError('invalid-argument', req.data.text !== undefined ? UNREADABLE_TEXT : UNREADABLE);
      throw new HttpsError('unavailable', 'Could not read the order right now.');
    }
  },
);

// ---------- 1-hour reminders ----------

/** Sets an alarm for one order. Saving the same order again at the same time doesn't set a second one. */
async function scheduleReminder(orderId, order) {
  const plan = planReminder(orderId, order, Date.now());
  if (!plan) return;
  try {
    await getFunctions()
      .taskQueue('orderReminder')
      .enqueue({ orderId, dueAt: plan.dueAt }, { scheduleTime: new Date(plan.at), id: plan.id });
  } catch (e) {
    if (e?.code !== 'functions/task-already-exists') throw e;
  }
}

/** Stop retrying a save's alarm after this long (a problem that lasts hours needs a fix, not more tries). */
const RETRY_FOR_MS = 6 * 60 * 60_000;

/** Every time an order is saved: set its alarm (completed, deleted or moved orders are checked when it rings),
 *  and when the kitchen edited it, tell the phones what changed.
 *  retry: if setting the alarm fails (e.g. a short Cloud Tasks outage), Firebase runs this again. A repeat is safe:
 *  the alarm's id makes the same alarm count once, and the edit alert is sent only after the alarm is set. */
export const orderSaved = onDocumentWritten({ document: 'orders/{orderId}', maxInstances: 3, retry: true }, async (event) => {
  const after = event.data?.after?.data() ?? null;
  const before = event.data?.before?.data() ?? null;
  const { orderId } = event.params;
  const age = Date.now() - Date.parse(event.time);
  if (age > RETRY_FOR_MS) {
    logger.error(`orderSaved: gave up on order ${orderId} after ${Math.round(age / 60_000)} min of retries`);
    return;
  }
  // Throws on failure, so the whole save is tried again.
  if (shouldSchedule(before, after)) await scheduleReminder(orderId, after); // else nothing moves the alarm
  const edit = kitchenEdit(before, after);
  // The tag makes a repeat replace the same alert on the phone.
  if (edit) {
    try {
      await sendToAllDevices(editAlertFor(after, edit), `edit-${orderId}-${edit.at}`);
    } catch (e) {
      logger.error('kitchen edit alert failed', e); // never retried: the alarm above is what matters
    }
  }
});

/** The alarm: re-reads the order and sends the alert to every device that turned alerts on. */
export const orderReminder = onTaskDispatched(
  { retryConfig: { maxAttempts: 3, minBackoffSeconds: 30 }, rateLimits: { maxConcurrentDispatches: 3 }, maxInstances: 3 },
  async (req) => {
    const { orderId, dueAt } = req.data ?? {};
    if (typeof orderId !== 'string' || typeof dueAt !== 'number') return;
    const db = getFirestore();
    const snap = await db.doc(`orders/${orderId}`).get();
    const order = snap.exists ? snap.data() : null;
    const now = Date.now();
    const what = onRing(order, { dueAt }, now);
    if (what === 'later') return scheduleReminder(orderId, order);
    if (what === 'skip') return;

    const result = await sendToAllDevices(alertFor(order, now), `order-${orderId}`, 'high');
    // Remember it was sent for this time, so a retry or a move away and back doesn't ring again.
    if (result.sent > 0) return void (await snap.ref.update({ remindedFor: dueAt }));
    // Nobody got it: an error in Cloud Logging, with the order id.
    logger.error(`orderReminder: the 1-hour reminder for order ${orderId} reached no phone (${result.failed} failed)`);
    // The failure may pass (not just phones that are gone): throw, so Cloud Tasks tries again.
    if (sendShouldRetry(result)) throw new Error(`reminder for order ${orderId}: no phone got it (${result.failed} failed), trying again`);
  },
);

// ---------- 30-minute reservation alerts (front app only) ----------

async function scheduleResReminder(id, r) {
  const plan = planResReminder(id, r, Date.now());
  if (!plan) return;
  try {
    await getFunctions().taskQueue('reservationReminder').enqueue({ id, dueAt: plan.dueAt }, { scheduleTime: new Date(plan.at), id: plan.id });
  } catch (e) {
    if (e?.code !== 'functions/task-already-exists') throw e;
  }
}

/** Every time a reservation is saved: set its alarm (arrived, cancelled or moved ones are checked when it rings). */
export const reservationSaved = onDocumentWritten({ document: 'reservations/{id}', maxInstances: 3, retry: true }, async (event) => {
  const after = event.data?.after?.data() ?? null;
  const before = event.data?.before?.data() ?? null;
  if (Date.now() - Date.parse(event.time) > RETRY_FOR_MS) return void logger.error(`reservationSaved: gave up on ${event.params.id}`);
  if (shouldScheduleRes(before, after)) await scheduleResReminder(event.params.id, after);
});

/** The alarm: re-reads the reservation and alerts the front app's phones and tablets (never the manager's). */
export const reservationReminder = onTaskDispatched(
  { retryConfig: { maxAttempts: 3, minBackoffSeconds: 30 }, rateLimits: { maxConcurrentDispatches: 3 }, maxInstances: 3 },
  async (req) => {
    const { id, dueAt } = req.data ?? {};
    if (typeof id !== 'string' || typeof dueAt !== 'number') return;
    const snap = await getFirestore().doc(`reservations/${id}`).get();
    const r = snap.exists ? snap.data() : null;
    const now = Date.now();
    const what = onResRing(r, { dueAt }, now);
    if (what === 'later') return scheduleResReminder(id, r);
    if (what === 'skip' || !isBooked(r)) return;
    const result = await sendToAllDevices(resAlertFor(r, now), `res-${id}`, 'high', { frontOnly: true });
    if (result.sent > 0) return void (await snap.ref.update({ remindedFor: dueAt }));
    logger.error(`reservationReminder: the 30-minute alert for ${id} reached no front device (${result.failed} failed)`);
    if (sendShouldRetry(result)) throw new Error(`reservation ${id}: no front device got it, trying again`);
  },
);

// ---------- Morning summary ----------

/** 9:00 AM restaurant time: one alert listing today's open catering orders. No orders today, no alert. */
export const morningSummary = onSchedule(
  { schedule: '0 9 * * *', timeZone: TIME_ZONE, retryCount: 1, maxInstances: 1 },
  async () => {
    const now = Date.now();
    const snap = await getFirestore()
      .collection('orders')
      .where('dueAt', '>=', now - SUMMARY_WINDOW_MS)
      .where('dueAt', '<=', now + SUMMARY_WINDOW_MS)
      .get();
    const today = todaysOrders(snap.docs.map((d) => ({ ...d.data(), id: d.id })), now);
    const alert = summaryFor(today);
    if (!alert) return void logger.info('morningSummary: no catering orders today');
    await sendToAllDevices(alert, `summary-${restaurantDay(now)}`);
  },
);

// ---------- Kitchen tablet gone quiet ----------

/** Every 5 minutes: if the kitchen tablet stopped reporting in (heartbeats/kitchen) while people are in the
 *  kitchen (staff schedule hours, not the break), the phones get one alert, and one more when it is back.
 *  What was sent is kept in serverState/kitchenSilent (server only). See kitchenWatch.js. */
export const kitchenWatch = onSchedule(
  { schedule: '*/5 * * * *', timeZone: TIME_ZONE, retryCount: 0, maxInstances: 1, memory: '256MiB' },
  async () => {
    const db = getFirestore();
    const stateRef = db.doc('serverState/kitchenSilent');
    const [beat, staff, saved] = await Promise.all([db.doc('heartbeats/kitchen').get(), db.doc('singletons/staffConfig').get(), stateRef.get()]);
    const { alert, state } = kitchenCheck({
      lastSeen: beat.get('lastSeen'),
      state: saved.exists ? saved.data() : null,
      staff: staff.exists ? staff.data() : null,
      now: Date.now(),
    });
    if (alert) {
      const result = await sendToAllDevices(alert, 'kitchen-silent', 'high', { managersOnly: true });
      if (result.sent === 0 && result.failed > 0) return; // sends failed: try again on the next check
      logger.warn(`kitchenWatch: ${alert.title}`);
    }
    if (state === null) await stateRef.delete();
    else if (state) await stateRef.set(state);
  },
);

// ---------- Google Cloud budget ----------

/** The billing budget (set up once in the Google Cloud console, connected to the BUDGET_TOPIC topic) posts here.
 *  Each new threshold passed in a month (e.g. 50%, 90%, 100%) sends one alert. See budget.js. */
export const budgetAlert = onMessagePublished({ topic: BUDGET_TOPIC, retry: false, maxInstances: 1, memory: '256MiB' }, async (event) => {
  let json = null;
  try {
    json = event.data.message.json;
  } catch {
    // not JSON: ignored below
  }
  const msg = readBudget(json);
  if (!msg) return void logger.warn('budgetAlert: could not read the budget message');
  const stateRef = getFirestore().doc('serverState/budget');
  const saved = await stateRef.get();
  const { alert, state } = budgetCheck(msg, saved.exists ? saved.data() : null);
  logger.info(`budgetAlert: ${msg.cost} of ${msg.budget} ${msg.currency} this month (${msg.month})`);
  if (!alert) return;
  const result = await sendToAllDevices(alert, `budget-${msg.month}`, 'high', { managersOnly: true });
  if (result.sent > 0 && state) await stateRef.set(state);
});

// ---------- Toast menu ----------

/**
 * Kitchen tablet: once an hour its app reads Tabla's Toast ordering page (Toast blocks cloud servers, so the
 * tablet does it over the restaurant's internet) and sends { menus } or { error } here. Saves the menu to
 * toastMenu/current only when something changed, keeps toastMenu/status, and alerts the phones once if it keeps failing.
 */
export const reportToastMenu = onCall({ memory: '256MiB', timeoutSeconds: 30, maxInstances: 2 }, async (req) => {
  await mustBeAllowed(req);
  if (JSON.stringify(req.data ?? null).length > 3_000_000) throw new HttpsError('invalid-argument', 'Menu report too big.');
  const db = getFirestore();
  const currentRef = db.doc('toastMenu/current');
  const statusRef = db.doc('toastMenu/status');
  const now = Date.now();
  const source = 'kitchen tablet';
  const { menu, error } = readReport(req.data);
  let result;
  let saveError = null;
  if (menu) {
    try {
      const saved = await currentRef.get();
      if (saved.get('hash') !== menu.hash) {
        await currentRef.set({ ...menu, changedAt: now, source });
        logger.info(`reportToastMenu: menu changed (${menu.itemCount} items, ${menu.soldOutCount} sold out)`);
      }
      result = { ok: true, source, itemCount: menu.itemCount, soldOutCount: menu.soldOutCount };
    } catch (e) {
      // Saving failed (e.g. the menu grew too big): count it as a failed try, so it alerts like any other.
      logger.error('reportToastMenu: could not save the menu', e);
      saveError = e;
      result = { ok: false, error: `could not save the menu: ${e?.message ?? e}` };
    }
  } else {
    logger.warn('reportToastMenu: the tablet could not read the Toast menu', error);
    result = { ok: false, error };
  }
  const prev = (await statusRef.get()).data() ?? null;
  const { status, alert } = nextStatus(prev, result, now);
  await statusRef.set(status);
  if (alert) await sendToAllDevices({ ...alert, link: MENU_LINK }, 'toast-menu');
  if (saveError) throw new HttpsError('internal', 'Could not save the menu.');
  return result;
});

/**
 * Screens > Make a poster: a Toast dish's photo, by item id, as { type, data (base64) }, or null when there is none.
 * Toast's photo host doesn't let a web page draw its pictures, so the server fetches it. Only photos saved in
 * toastMenu/current can be asked for.
 */
export const menuPhoto = onCall({ memory: '256MiB', timeoutSeconds: 20, maxInstances: 3 }, async (req) => {
  await mustBeAllowed(req);
  const menu = (await getFirestore().doc('toastMenu/current').get()).data();
  const url = photoUrlFor(menu, req.data?.itemId);
  if (!url) return null;
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(12_000) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!res.ok || !PHOTO_TYPES.includes(type)) return null;
    if (Number(res.headers.get('content-length') ?? 0) > MAX_PHOTO_BYTES) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_PHOTO_BYTES) return null;
    return { type, data: bytes.toString('base64') };
  } catch (e) {
    logger.warn(`menuPhoto: could not fetch the photo of ${req.data?.itemId}`, e?.message ?? e);
    return null;
  }
});

// ---------- Menu boards (see boards.js) ----------

/** Counts one Claude call for boards; false when today's limit is used up. */
async function takeBoardCall(now = Date.now()) {
  const db = getFirestore();
  const ref = db.doc(boardUsageDoc(now));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count = snap.exists ? Number(snap.get('count')) || 0 : 0;
    if (count >= BOARD_LIMIT) return false;
    tx.set(ref, { count: count + 1, updatedAt: now });
    return true;
  });
}

/** A menu board's dishes changed: Claude lays it out again. Returns { parts, names }. Saves nothing. */
export const boardLayout = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120, memory: '256MiB', maxInstances: 2 }, async (req) => {
  await mustBeAllowed(req);
  const problem = checkLayoutRequest(req.data);
  if (problem) throw new HttpsError('invalid-argument', problem);
  if (!(await takeBoardCall())) throw new HttpsError('resource-exhausted', 'Daily limit for menu boards reached.');
  try {
    return await layoutBoard(new Anthropic({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 2 }), req.data);
  } catch (e) {
    logger.error('boardLayout failed', e);
    throw new HttpsError('unavailable', 'Could not lay out the board right now.');
  }
});

/** Looks at a board's two drawn pictures before they go live. Returns { ok, problems }. */
export const boardCheck = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120, memory: '256MiB', maxInstances: 2 }, async (req) => {
  await mustBeAllowed(req);
  const problem = checkCheckRequest(req.data);
  if (problem) throw new HttpsError('invalid-argument', problem);
  if (!(await takeBoardCall())) throw new HttpsError('resource-exhausted', 'Daily limit for menu boards reached.');
  try {
    return await checkBoard(new Anthropic({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 2 }), req.data);
  } catch (e) {
    logger.error('boardCheck failed', e);
    throw new HttpsError('unavailable', 'Could not check the board right now.');
  }
});

/** Tells the manager phones a board changed by itself (with Undo in the app), or couldn't. */
export const boardAlert = onCall({ memory: '256MiB', timeoutSeconds: 30, maxInstances: 2 }, async (req) => {
  await mustBeAllowed(req);
  const alert = boardAlertFor(req.data);
  if (!alert) throw new HttpsError('invalid-argument', 'Unknown board alert.');
  const day = boardUsageDoc(Date.now()).replace('boards-', 'boardAlerts-');
  const db = getFirestore();
  const ok = await db.runTransaction(async (tx) => {
    const snap = await tx.get(db.doc(day));
    const count = snap.exists ? Number(snap.get('count')) || 0 : 0;
    if (count >= 10) return false;
    tx.set(db.doc(day), { count: count + 1 });
    return true;
  });
  if (!ok) return { sent: 0 };
  return sendToAllDevices({ ...alert, link: MENU_LINK.replace('/screens', '/screens/tv1') }, 'menu-board', 'normal', { managersOnly: true });
});

/** Sends one alert to every phone that turned alerts on, 500 at a time, and forgets phones that are gone.
 *  managersOnly: skips phones whose alerts were turned on in the front app (addresses saved before the app was
 *  recorded count as manager, so no manager loses an alert; each phone records it the next time it opens Catering).
 *  frontOnly: only phones whose alerts were turned on in the front app (reservation alerts).
 *  Returns { sent, failed, removed }: how many got it, how many didn't, and how many of those were gone for good. */
async function sendToAllDevices(alert, tag, urgency = 'normal', { managersOnly = false, frontOnly = false } = {}) {
  // Once per address: a phone that turned alerts on before addresses moved to their own secret id has two docs
  // with the same address, and must still get each alert once.
  const seen = new Set();
  const docs = (await getFirestore().collection('pushTokens').get()).docs.filter((d) => {
    const token = d.get('token');
    if (typeof token !== 'string' || seen.has(token)) return false;
    if (managersOnly && d.get('app') === 'front') return false;
    if (frontOnly && d.get('app') !== 'front') return false; // reservations ring only on the front app
    seen.add(token);
    return true;
  });
  if (!docs.length) {
    // An error (not info), so it shows among Cloud Logging's errors: with alerts on nowhere, nobody hears them.
    logger.error(`${tag} alert reached no phone: no devices have alerts on (turn alerts on in the manager app on each phone)`);
    return { sent: 0, failed: 0, removed: 0 };
  }
  let sent = 0;
  let failed = 0;
  let removed = 0;
  for (const batch of chunks(docs)) {
    const tokens = batch.map((d) => d.get('token'));
    const res = await getMessaging().sendEachForMulticast({
      tokens,
      data: { ...alert, tag },
      webpush: { headers: { Urgency: urgency, TTL: '3600' } },
    });
    sent += res.successCount;
    failed += res.failureCount;
    const dead = deadTokens(tokens, res.responses);
    removed += dead.length;
    await Promise.all(batch.filter((d) => dead.includes(d.get('token'))).map((d) => d.ref.delete().catch(() => {})));
  }
  if (sent === 0) logger.error(`${tag} alert reached no phone: all ${failed} sends failed (${removed} phones were gone)`);
  else logger.info(`${tag} alert: sent ${sent}, failed ${failed}, removed ${removed}`);
  return { sent, failed, removed };
}

// ---------- Approved devices ----------
// See devices.js. access/locked exists = locked; access/code = the code's hash (server only);
// access/info = what the Devices screen shows; devices/{uid} = one approved device; codeTries/* = wrong-code counters.

const isApproved = (req) => req.auth?.token?.tabla === true;
const isLocked = async () => (await getFirestore().doc('access/locked').get()).exists;

/** Server calls from the apps: an approved device, or any signed-in device while the app is still open. */
async function mustBeAllowed(req) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please open the Tabla app.');
  if (!isApproved(req) && (await isLocked())) throw new HttpsError('permission-denied', 'This device is not approved yet.');
}

/** Marks a device approved: the claim on its sign-in, and its row in the Devices list. */
async function approve(uid, how, data) {
  const db = getFirestore();
  let count = (await db.collection('devices').count().get()).data().count;
  if (count >= MAX_DEVICES) {
    // Make room: devices not seen for 30 days (each lost sign-in leaves one behind) are removed like "Remove" does.
    const all = (await db.collection('devices').get()).docs.map((d) => ({ ...d.data(), id: d.id }));
    const old = staleDevices(all, Date.now()).slice(0, 50);
    for (const d of old) {
      await db.doc(`devices/${d.id}`).delete();
      await getAuth().deleteUser(d.id).catch((e) => {
        if (e?.code !== 'auth/user-not-found') logger.warn(`could not remove the sign-in of old device ${shortId(d.id)}`, e);
      });
    }
    if (old.length) logger.info(`removed ${old.length} devices not seen for 30 days to make room`);
    count -= old.length;
  }
  if (count >= MAX_DEVICES) throw new HttpsError('resource-exhausted', 'Too many devices. Please remove old ones in More > Devices.');
  await getAuth().setCustomUserClaims(uid, { tabla: true });
  const now = Date.now();
  await db.doc(`devices/${uid}`).set({ id: uid, app: appName(data?.app), model: deviceModel(data?.model), name: null, how, approvedAt: now, lastSeen: now });
  logger.info(`device ${shortId(uid)} approved (${how}, ${appName(data?.app)})`);
}

/**
 * Every app calls this when it opens (and every few hours). Approved: refreshes "last seen".
 * Not approved: approves it while the app is open (not locked); when locked, says a code is needed.
 */
export const checkIn = onCall({ memory: '256MiB', timeoutSeconds: 20, maxInstances: 3 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please open the Tabla app.');
  const uid = req.auth.uid;
  const ref = getFirestore().doc(`devices/${uid}`);
  const saved = isApproved(req) ? await ref.get() : null;
  if (saved?.exists) {
    const now = Date.now();
    const app = appName(req.data?.app);
    if (now - (saved.get('lastSeen') ?? 0) >= SEEN_EVERY_MS || saved.get('app') !== app) await ref.update({ lastSeen: now, app });
    return { approved: true };
  }
  // Not approved (or approved but no longer in the list: a leftover of a removed device).
  if (await isLocked()) {
    if (saved) await getAuth().setCustomUserClaims(uid, null);
    return { approved: false };
  }
  await approve(uid, 'open', req.data);
  return { approved: true };
});

/** The code screen: approves this device when the restaurant code is right. Wrong codes are limited. */
export const enterCode = onCall({ memory: '256MiB', timeoutSeconds: 20, maxInstances: 2 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please open the Tabla app.');
  const uid = req.auth.uid;
  const code = typeof req.data?.code === 'string' ? req.data.code.trim() : '';
  const db = getFirestore();
  const mine = db.doc(`codeTries/${uid}`);
  const all = db.doc('codeTries/all');
  const now = Date.now();
  // Counted in one step, so many tries at once can't slip past the limit.
  const verdict = await db.runTransaction(async (tx) => {
    const [m, a, saved] = await Promise.all([tx.get(mine), tx.get(all), tx.get(db.doc('access/code'))]);
    if (triesLeft(m.data(), DEVICE_TRIES, now) === 0) return { wait: waitMinutes(m.data(), DEVICE_TRIES, now) };
    if (triesLeft(a.data(), ALL_TRIES, now) === 0) return { wait: waitMinutes(a.data(), ALL_TRIES, now) };
    if (!saved.exists) return { noCode: true };
    if (CODE_RE.test(code) && codeMatches(code, saved.data())) return { ok: true };
    tx.set(mine, afterWrong(m.data(), DEVICE_TRIES, now));
    tx.set(all, afterWrong(a.data(), ALL_TRIES, now));
    return { wrong: true };
  });
  if (verdict.wait) throw new HttpsError('resource-exhausted', `Too many wrong codes. Please wait ${verdict.wait} minute${verdict.wait === 1 ? '' : 's'} and try again.`);
  if (verdict.noCode) throw new HttpsError('failed-precondition', 'No restaurant code is set yet. Set one in the manager app: More > Devices.');
  if (verdict.wrong) {
    logger.warn(`enterCode: wrong code from device ${shortId(uid)}`);
    throw new HttpsError('permission-denied', "That code didn't work. Please try again.");
  }
  await approve(uid, 'code', req.data);
  await mine.delete().catch(() => {});
  return { approved: true };
});

/** More > Devices (manager phones only, see mayManage): set the code, lock or open the app, rename, remove or
 *  mark a device as a manager phone. */
export const manageDevices = onCall({ memory: '256MiB', timeoutSeconds: 30, maxInstances: 2 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please open the Tabla app.');
  if (!isApproved(req)) throw new HttpsError('permission-denied', 'This device is not approved.');
  const db = getFirestore();
  const { action } = req.data ?? {};
  const now = Date.now();
  const managers = (await db.collection('devices').where('manager', '==', true).get()).docs.map((d) => ({ ...d.data(), id: d.id }));
  if (!mayManage(req.auth.uid, managers, now)) {
    throw new HttpsError('permission-denied', 'Only a manager phone can change this. Please ask the manager.');
  }
  const info = db.doc('access/info');
  if (action === 'setCode') {
    const code = typeof req.data.code === 'string' ? req.data.code.trim() : '';
    if (!CODE_RE.test(code)) throw new HttpsError('invalid-argument', CODE_RULE);
    await db.doc('access/code').set({ ...hashCode(code), at: now });
    await info.set({ codeSetAt: now, updatedAt: now }, { merge: true });
    await db.doc('codeTries/all').delete().catch(() => {});
    logger.info(`restaurant code changed by device ${shortId(req.auth.uid)}`);
    return { ok: true };
  }
  if (action === 'lock') {
    if (!(await db.doc('access/code').get()).exists) throw new HttpsError('failed-precondition', 'Set the restaurant code first.');
    await db.doc('access/locked').set({ at: now });
    await info.set({ locked: true, lockedAt: now, updatedAt: now }, { merge: true });
    logger.info(`app locked to approved devices by device ${shortId(req.auth.uid)}`);
    return { ok: true };
  }
  if (action === 'unlock') {
    await db.doc('access/locked').delete();
    await info.set({ locked: false, lockedAt: null, updatedAt: now }, { merge: true });
    logger.info(`app opened again by device ${shortId(req.auth.uid)}`);
    return { ok: true };
  }
  const uid = typeof req.data.uid === 'string' ? req.data.uid : '';
  if (!uid || uid.includes('/')) throw new HttpsError('invalid-argument', 'Which device?');
  const ref = db.doc(`devices/${uid}`);
  if (action === 'rename') {
    if (!(await ref.get()).exists) throw new HttpsError('not-found', 'That device is no longer in the list.');
    await ref.update({ name: cleanName(req.data.name) });
    return { ok: true };
  }
  if (action === 'setManager') {
    if (!(await ref.get()).exists) throw new HttpsError('not-found', 'That device is no longer in the list.');
    await ref.update({ manager: req.data.manager === true });
    logger.info(`device ${shortId(uid)} ${req.data.manager === true ? 'made' : 'no longer'} a manager phone by device ${shortId(req.auth.uid)}`);
    return { ok: true };
  }
  if (action === 'remove') {
    if (uid === req.auth.uid) throw new HttpsError('failed-precondition', "You can't remove the device you are using.");
    await ref.delete();
    // Deleting its sign-in signs it out within minutes; the app then signs in again as a new, unapproved device.
    try {
      await getAuth().deleteUser(uid);
    } catch (e) {
      if (e?.code !== 'auth/user-not-found') throw e;
    }
    logger.info(`device ${shortId(uid)} removed by device ${shortId(req.auth.uid)}`);
    return { ok: true };
  }
  throw new HttpsError('invalid-argument', 'Unknown action.');
});
