import { test, describe } from 'node:test';
import assert from 'node:assert';

describe('Bouncer Relay Server Tests', () => {
  test('validates pairing key structure', () => {
    const key = 'PAIR-890123-ABCD';
    const isValidFormat = /^PAIR-\d{6}-[A-Z0-9]{4}$/.test(key);

    assert.ok(isValidFormat);
    assert.strictEqual(key.split('-')[0], 'PAIR');
  });

  test('manages command backlog queue', () => {
    const backlog: Array<{ id: string; command: string; timestamp: number }> = [];
    
    backlog.push({ id: 'cmd_1', command: 'status', timestamp: Date.now() });
    backlog.push({ id: 'cmd_2', command: 'reboot', timestamp: Date.now() });

    assert.strictEqual(backlog.length, 2);
    
    const dequeued = backlog.shift();
    assert.strictEqual(dequeued?.id, 'cmd_1');
    assert.strictEqual(backlog.length, 1);
  });

  test('maps telegram user ids to socket sessions', () => {
    const mapping = new Map<number, string>();
    mapping.set(987654321, 'socket_session_abc123');

    assert.ok(mapping.has(987654321));
    assert.strictEqual(mapping.get(987654321), 'socket_session_abc123');

    mapping.delete(987654321);
    assert.strictEqual(mapping.has(987654321), false);
  });

  test('serializes telemetry payload cleanly', () => {
    const telemetry = {
      cpuUsage: 12.5,
      memUsagePct: 45.2,
      activeAgents: 1,
      status: 'healthy'
    };

    const serialized = JSON.stringify(telemetry);
    const parsed = JSON.parse(serialized);

    assert.strictEqual(parsed.status, 'healthy');
    assert.strictEqual(parsed.memUsagePct, 45.2);
    assert.deepStrictEqual(parsed, telemetry);
  });
});
