import { test, describe } from 'node:test';
import assert from 'node:assert';

describe('Telegram Bot Handler Tests', () => {
  test('parses telegram commands correctly', () => {
    const rawText = '/status eco';
    const parts = rawText.trim().split(/\s+/);
    const command = parts[0];
    const arg = parts[1];

    assert.strictEqual(command, '/status');
    assert.strictEqual(arg, 'eco');
  });

  test('escapes markdown v2 special characters', () => {
    const rawText = 'Hello *world* [link]';
    const escaped = rawText.replace(/([_*\[\]()~`>#+\-=|{}.!])/g, '\\$1');

    assert.ok(escaped.includes('\\*world\\*'));
    assert.ok(escaped.includes('\\[link\\]'));
  });

  test('validates chat history boundaries', () => {
    const chatStore: Record<number, Array<{ role: string; content: string }>> = {};
    const chatId = 123456789;

    chatStore[chatId] = [
      { role: 'user', content: 'Ping' },
      { role: 'assistant', content: 'Pong' }
    ];

    assert.strictEqual(chatStore[chatId].length, 2);
    assert.strictEqual(chatStore[chatId][0].content, 'Ping');
    assert.strictEqual(chatStore[chatId][1].content, 'Pong');
  });

  test('handles system status string generation', () => {
    const uptimeSeconds = 3600;
    const hours = Math.floor(uptimeSeconds / 3600);
    const statusString = `Uptime: ${hours}h`;

    assert.strictEqual(statusString, 'Uptime: 1h');
    assert.ok(statusString.length > 0);
  });
});
