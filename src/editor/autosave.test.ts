import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutoSaver, type SaveState } from './autosave.ts';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('saves only the latest value after changes stop', async () => {
  const saved: number[] = [];
  const saver = new AutoSaver<number>({ delay: 20, save: async (value) => void saved.push(value) });
  saver.schedule(1);
  saver.schedule(2);
  saver.schedule(3);
  assert.deepEqual(saved, []);
  await wait(60);
  assert.deepEqual(saved, [3]);
  assert.equal(saver.state, 'saved');
});

test('flush saves immediately and waits for the write', async () => {
  const saved: string[] = [];
  const saver = new AutoSaver<string>({
    delay: 10_000,
    save: async (value) => {
      await wait(10);
      saved.push(value);
    },
  });
  saver.schedule('closing');
  await saver.flush();
  assert.deepEqual(saved, ['closing']);
  await saver.flush(); // nothing pending: no second write
  assert.deepEqual(saved, ['closing']);
});

test('saves never overlap and finish in order', async () => {
  const events: string[] = [];
  const saver = new AutoSaver<string>({
    delay: 0,
    save: async (value) => {
      events.push(`start ${value}`);
      await wait(20);
      events.push(`end ${value}`);
    },
  });
  saver.schedule('a');
  const first = saver.flush();
  saver.schedule('b');
  await Promise.all([first, saver.flush()]);
  assert.deepEqual(events, ['start a', 'end a', 'start b', 'end b']);
});

test('a failed save is reported and retried on the next flush', async () => {
  const states: SaveState[] = [];
  let attempts = 0;
  const saved: number[] = [];
  const saver = new AutoSaver<number>({
    delay: 10_000,
    save: async (value) => {
      attempts++;
      if (attempts === 1) throw new Error('disk full');
      saved.push(value);
    },
    onStateChange: (state) => states.push(state),
  });
  saver.schedule(7);
  await assert.rejects(saver.flush(), /disk full/);
  assert.equal(saver.state, 'failed');
  await saver.flush();
  assert.deepEqual(saved, [7]);
  assert.deepEqual(states, ['pending', 'saving', 'failed', 'saving', 'saved']);
});
