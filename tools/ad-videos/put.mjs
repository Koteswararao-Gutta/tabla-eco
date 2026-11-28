// One-off (asked for by the owner 2026-11-28): swaps the live catering ad for the 1-minute pair and makes it
// play every 5 minutes (Slot.every). TV 1 (left) plays ads/catering-left-3.mp4 with sound, TV 2 (right)
// ads/catering-right-3.mp4 muted (no sound in it); TV 3 / TV 4 mirror them. Adds two NEW picture records
// (a still of each video's last frame), then points the existing ad spot at them. The 30 s ad's records stay
// saved; it just stops playing. Deletes nothing. Running it again changes nothing new.
import { readFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const here = new URL('.', import.meta.url).pathname;
initializeApp({ credential: cert(JSON.parse(process.env.SA)) });
const db = getFirestore();

const SECONDS = 60; // the videos are exactly 60.0 s
const EVERY = { by: 'minutes', n: 5 };
const PICS = [
  { id: 'ad-catering-left-3', file: 'poster-left-3.jpg', name: 'Catering ad 1 min (left, video with sound)', video: { src: 'ads/catering-left-3.mp4', sound: true, seconds: 60 } },
  { id: 'ad-catering-right-3', file: 'poster-right-3.jpg', name: 'Catering ad 1 min (right, video)', video: { src: 'ads/catering-right-3.mp4', sound: false, seconds: 60 } },
];
const SLOT_ID = 'ad-catering-1';

const slot = await db.doc('slots/' + SLOT_ID).get();
if (!slot.exists) throw new Error('The ad spot ' + SLOT_ID + ' is missing; nothing changed.');
console.log('Ad spot now:', JSON.stringify(slot.data()));
const now = Date.now();

for (const p of PICS) {
  const bytes = readFileSync(here + p.file);
  await db.doc('pictureData/' + p.id).set({ type: 'image/jpeg', data: bytes.toString('base64') });
  await db.doc('pictures/' + p.id).set({ id: p.id, name: p.name, width: 1920, height: 1080, createdAt: now, video: p.video });
  console.log('Picture saved:', p.id, bytes.length, 'bytes');
}
await db.doc('slots/' + SLOT_ID).update({ seconds: SECONDS, every: EVERY, endsAt: null, 'pictures.tv1': PICS[0].id, 'pictures.tv2': PICS[1].id });
console.log('Ad spot updated:', SLOT_ID, SECONDS, 's, every', JSON.stringify(EVERY));

// Every TV starts the new loop together, from the first menu picture (as the manager app does after a change).
const slots = (await db.collection('slots').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const first = slots.filter((s) => typeof s.order === 'number' && (s.kind ?? 'menu') !== 'catering').sort((a, b) => a.order - b.order)[0];
await db.doc('singletons/loop').set({ anchor: Date.now(), firstSlotId: first ? first.id : null });
console.log('Loop restarted from', first ? first.id : 'the top', '- done.');
console.log('Slots now:', JSON.stringify(slots.map((s) => ({ id: s.id, order: s.order, seconds: s.seconds, kind: s.kind ?? null, every: s.every ?? null, endsAt: s.endsAt ?? null }))));
