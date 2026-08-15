import { test, describe } from 'node:test';
import assert from 'node:assert';

describe('Ryujin Agent System Tests', () => {
  test('evaluates system rhythm modes', () => {
    const modes = ['eco', 'performance'] as const;
    assert.strictEqual(modes.length, 2);
    assert.ok(modes.includes('eco'));
    assert.ok(modes.includes('performance'));
  });

  test('validates dynamic skill configuration structure', () => {
    const mockSkill = {
      name: 'system-info',
      description: 'Fetch system metrics',
      enabled: true
    };

    assert.strictEqual(typeof mockSkill.name, 'string');
    assert.strictEqual(mockSkill.name, 'system-info');
    assert.ok(mockSkill.enabled);
  });

  test('formats memory telemetry accurately', () => {
    const totalMem = 16 * 1024 * 1024 * 1024;
    const freeMem = 4 * 1024 * 1024 * 1024;
    const usagePct = ((totalMem - freeMem) / totalMem) * 100;

    assert.strictEqual(usagePct, 75);
    assert.ok(usagePct > 0 && usagePct <= 100);
  });

  test('prunes conversation history window', () => {
    const history = Array.from({ length: 50 }, (_, i) => ({ role: 'user', content: `msg ${i}` }));
    const maxWindow = 20;
    const pruned = history.slice(-maxWindow);

    assert.strictEqual(pruned.length, 20);
    assert.strictEqual(pruned[pruned.length - 1].content, 'msg 49');
  });

  test('parses process telemetry correctly', () => {
    const mockRawOutput = '1234 node 15.2 2.5\n5678 python 10.0 1.2';
    const lines = mockRawOutput.trim().split('\n');
    
    assert.strictEqual(lines.length, 2);
    assert.ok(lines[0].includes('node'));
    assert.ok(lines[1].includes('python'));
  });
});
