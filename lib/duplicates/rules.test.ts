import { describe, expect, it } from 'vitest';
import { systemOf } from './collect';
import { numberedStem, samePerson, type Device } from './rules';
import { cardModel, cleanSignals, machineKey, machineKind } from './signals';

const HOUR = 3_600_000;
const pc: Device = { machine: 'm1', kind: 'pc', ip: 'i1', system: 'Windows', timezone: 'Europe/Berlin', seenAt: 1000 * HOUR };
const ada = { email: 'ada@x.test', createdAt: 0 };
const bob = { email: 'bob@x.test', createdAt: 0 };
const twin = (n: number, days = 0) => ({ email: `reqacc${n}@gmail.com`, createdAt: days * 24 * HOUR });
const ask = (mine: Partial<Device>, theirs: Partial<Device>) => samePerson(ada, { ...pc, ...mine }, bob, { ...pc, ...theirs });

describe('samePerson', () => {
  it('links the same computer at the same address', () => {
    expect(ask({}, {})).toBe('computer and address');
    expect(ask({}, { seenAt: 900 * HOUR })).toBe('computer and address');
    expect(ask({}, { seenAt: 800 * HOUR })).toBeNull();
  });

  it('trusts the address of a common computer for a day only, and never links phones by it', () => {
    expect(ask({ kind: 'common' }, { seenAt: 980 * HOUR })).toBe('computer and address');
    expect(ask({ kind: 'common' }, { seenAt: 970 * HOUR })).toBeNull();
    expect(ask({ kind: 'phone' }, {})).toBeNull();
  });

  it('never links by one sign alone', () => {
    expect(ask({ ip: 'other' }, {})).toBeNull();
    expect(ask({ machine: 'other' }, {})).toBeNull();
    expect(ask({ machine: undefined, ip: undefined }, { machine: undefined, ip: undefined })).toBeNull();
    const far = { machine: 'other', ip: 'other' };
    expect(samePerson(twin(1), pc, twin(2), { ...pc, ...far })).toBeNull();
  });

  it('links numbered twins with one more sign, when they were made within a month', () => {
    expect(samePerson(twin(1), pc, twin(2, 20), { ...pc, ip: 'other' })).toBe('computer and name');
    expect(samePerson(twin(1), pc, twin(2, 20), { ...pc, machine: 'other' })).toBe('address and name');
    expect(samePerson(twin(1), pc, twin(2, 40), { ...pc, machine: 'other' })).toBeNull();
    expect(samePerson(twin(1), pc, twin(2), { ...pc, machine: 'other', system: 'macOS' })).toBeNull();
  });

  it('does not link numbered names because both have the same phone or Mac', () => {
    for (const kind of ['phone', 'common'] as const) {
      expect(samePerson(twin(1), { ...pc, kind }, twin(2), { ...pc, kind, ip: 'other' })).toBeNull();
    }
  });
});

describe('what the signs are made of', () => {
  it('finds the stem of numbered names', () => {
    expect(['r.eqacc4+x@gmail.com', 'reqacc17@gmail.com', 'reqacc@gmail.com', 'max1@x.test'].map(numberedStem)).toEqual(['reqacc@gmail.com', 'reqacc@gmail.com', null, null]);
    expect(numberedStem('michael87@gmail.com')).not.toBe(numberedStem('michael2003@yahoo.com'));
  });

  it('cleans what the page sends', () => {
    expect(cleanSignals({ gpu: ' RTX ', screenW: 1.4, screenH: 'tall', touchPoints: -1, mobile: 'no', extra: 1 })).toEqual({ gpu: 'RTX', screenW: 1 });
    expect([null, 'x', 7].map(cleanSignals)).toEqual([{}, {}, {}]);
  });

  it('has no key for a browser that says too little', () => {
    expect(machineKey({ gpu: 'RTX', timezone: 'UTC' })).toBeNull();
    expect(machineKey({ gpu: 'RTX', timezone: 'UTC', screenW: 1, screenH: 1 })).toContain('rtx');
  });

  it('gives one key to one computer, whatever the browser calls the card', () => {
    // Written after how the browsers name cards, not captured from them: Simona's list has the real try.
    const names = [
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0)',
      'NVIDIA GeForce RTX 4070/PCIe/SSE2',
      'NVIDIA GeForce RTX 4070, or similar',
    ];
    expect(new Set(names.map(cardModel))).toEqual(new Set(['geforce rtx 4070']));
    expect(['Apple GPU', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)'].map(cardModel)).toEqual(['apple', 'apple']);
    const phone = { gpu: 'Adreno 740', timezone: 'UTC', screenW: 400, screenH: 800 };
    expect(machineKey(phone)).toBe(machineKey({ ...phone, screenW: 800, screenH: 400 }));
  });

  it('knows which computers look alike', () => {
    expect([{ gpu: 'NVIDIA RTX 4070' }, { gpu: 'Apple M3' }, {}, { gpu: 'Adreno', mobile: true }].map(machineKind)).toEqual(['pc', 'common', 'common', 'phone']);
  });

  it('names a system the same in every browser', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
    expect([mac, `${mac} Firefox/140`, 'Mozilla/5.0 (iPhone; CPU iPhone OS 19 like Mac OS X)', 'Mozilla/5.0 (Linux; Android 16)', 'odd'].map(systemOf)).toEqual(['macOS', 'macOS', 'iOS', 'Android', undefined]);
  });
});
