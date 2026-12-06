import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardAlertFor, buildLayoutRequest, checkCheckRequest, checkLayoutRequest, layoutBoard, validLayout } from './boards.js';

const items = [
  { id: 'a', name: '121. Veg Dum Biryani', price: 13.99, hasPhoto: true },
  { id: 'b', name: '127. Egg Biryani', price: 15.99 },
  { id: 'c', name: '135. Goat Fry Biryani', price: 18.99, soldOut: true, hasPhoto: true },
];
const good = {
  parts: [{ left: ['a', 'b'], right: ['c'], photosLeft: ['a', 'b'], photosRight: ['c'] }],
  names: [{ id: 'a', name: 'Veg Dum Biryani' }, { id: 'b', name: 'Egg Biryani' }, { id: 'c', name: 'Goat Fry Biryani' }],
};

test('validLayout accepts a full layout and drops photos of dishes without one', () => {
  const { layout, problem } = validLayout(good, items);
  assert.equal(problem, undefined);
  assert.deepEqual(layout.parts[0].photosLeft, ['a']);
  assert.equal(layout.names.c, 'Goat Fry Biryani');
});

test('validLayout refuses missing, doubled, unknown dishes, long names and full TVs', () => {
  assert.match(validLayout({ ...good, parts: [{ ...good.parts[0], right: [] }] }, items).problem, /missing: c/);
  assert.match(validLayout({ ...good, parts: [{ ...good.parts[0], right: ['c', 'a'] }] }, items).problem, /twice/);
  assert.match(validLayout({ ...good, parts: [{ ...good.parts[0], right: ['c', 'zz'] }] }, items).problem, /Unknown/);
  assert.match(validLayout({ ...good, names: [...good.names.slice(0, 2), { id: 'c', name: 'x'.repeat(40) }] }, items).problem, /longer/);
  const many = Array.from({ length: 13 }, (_, i) => ({ id: 'm' + i, name: 'Dish ' + i }));
  assert.match(validLayout({ parts: [{ left: many.map((m) => m.id), right: [], photosLeft: [], photosRight: [] }], names: many.map((m) => ({ id: m.id, name: m.name })) }, many).problem, /at most 12/);
});

test('layoutBoard tries once more with the reason, then gives up', async () => {
  const sent = [];
  const replies = [{ parsed_output: { ...good, names: [] } }, { parsed_output: good }];
  const client = { messages: { parse: async (req) => (sent.push(req), replies.shift()) } };
  const layout = await layoutBoard(client, { title: 'Biryanis', items });
  assert.equal(sent.length, 2);
  assert.match(sent[1].messages[0].content, /could not be used: No name for a/);
  assert.deepEqual(layout.parts[0].left, ['a', 'b']);
  const bad = { messages: { parse: async () => ({ parsed_output: null, stop_reason: 'max_tokens' }) } };
  await assert.rejects(layoutBoard(bad, { title: 'Biryanis', items }), /not usable/);
});

test('requests are checked and the prompt carries the dishes and the old layout', () => {
  assert.equal(checkLayoutRequest({ title: 'Biryanis', items }), null);
  assert.ok(checkLayoutRequest({ title: '', items }));
  assert.ok(checkLayoutRequest({ title: 'x', items: [] }));
  assert.ok(checkCheckRequest({ title: 'x', left: 'abc' }));
  assert.equal(checkCheckRequest({ title: 'x', left: 'abc', right: 'def' }), null);
  const req = buildLayoutRequest({ title: 'Biryanis', items, previous: { parts: [] }, parts: 1 });
  assert.match(req.messages[0].content, /c \| 135\. Goat Fry Biryani \| \$18\.99 \| sold out \| has photo/);
  assert.match(req.messages[0].content, /used until now/);
});

test('board alerts', () => {
  assert.match(boardAlertFor({ title: 'Biryanis', what: 'updated' }).title, /updated: Biryanis/);
  assert.match(boardAlertFor({ title: 'Biryanis', what: 'failed' }).title, /not updated/);
  assert.equal(boardAlertFor({ title: '', what: 'updated' }), null);
});
