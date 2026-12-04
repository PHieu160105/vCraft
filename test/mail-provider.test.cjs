require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ConfigService } = require('@nestjs/config');
const { BrevoMailProvider } = require('../dist/modules/mail/providers/brevo-mail.provider');
const { MockMailProvider } = require('../dist/modules/mail/providers/mock-mail.provider');
const { MailService } = require('../dist/modules/mail/mail.service');
const config = new ConfigService({
  PUBLIC_URL: 'https://frontend.example', BREVO_API_KEY: 'fake-test-api-key',
  MAIL_FROM_EMAIL: 'sender@example.com', MAIL_FROM_NAME: 'vCraft',
});
const payload = {
  batchId: 'a'.repeat(24), batchCode: 'DH-TEST0001', to: 'buyer@example.com',
  recipientName: 'Buyer', quoteTitle: 'Order', workshopName: 'Studio',
  quantity: 10, traceUrl: 'https://frontend.example/#/trace/' + 'a'.repeat(24),
  items: [], qrBuffer: Buffer.from('test-qr-png'),
};
const prepared = {
  from: 'vCraft <sender@example.com>', senderEmail: 'sender@example.com', senderName: 'vCraft',
  to: payload.to, subject: 'Complete', html: '<p>QR</p>', text: 'Complete',
  attachments: [{ filename: 'qr.png', content: payload.qrBuffer, contentType: 'image/png' }],
};

test('Brevo HTTPS sends expected sender/base64 attachment and records acceptance', async () => {
  let sent;
  const provider = new BrevoMailProvider(config, async (url, options) => {
    sent = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ messageId: 'accepted-1' }), { status: 201 });
  });
  assert.deepEqual(await provider.send(prepared), { messageId: 'accepted-1' });
  assert.equal(sent.url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(sent.options.headers['api-key'], 'fake-test-api-key');
  assert.equal(sent.body.sender.email, prepared.senderEmail);
  assert.deepEqual(sent.body.attachment, [{ name: 'qr.png', content: payload.qrBuffer.toString('base64') }]);
});

test('Brevo errors, invalid JSON and uncertain timeouts do not replay POST or leak response bodies', async () => {
  for (const response of [
    () => new Response('private provider error', { status: 401 }),
    () => new Response('private provider error', { status: 429 }),
    () => new Response('private provider error', { status: 503 }),
    () => new Response('invalid-json', { status: 201 }),
    () => { throw new DOMException('private transport detail', 'TimeoutError'); },
  ]) {
    let calls = 0;
    const provider = new BrevoMailProvider(config, async () => { calls++; return response(); });
    await assert.rejects(provider.send(prepared),
      error => [502, 503].includes(error.status) && !/private|invalid-json/.test(error.message));
    assert.equal(calls, 1);
  }
});

test('Brevo email facade stores public QR, preserves attachment, and has no production outbox', async () => {
  const stored = [];
  let message;
  const service = new MailService(config, {
    mode: 'brevo', send: async value => { message = value; return { messageId: 'accepted-2' }; },
  }, { put: async (...args) => stored.push(args) });
  const result = await service.sendBatchCompletionEmail(payload);
  assert.equal(stored[0][0], 'qr/' + payload.batchId + '.png');
  assert.equal(stored[0][1], payload.qrBuffer);
  assert.ok(message.html.includes('https://frontend.example/qr/' + payload.batchId + '.png'));
  assert.ok(message.html.includes(payload.traceUrl));
  assert.equal(message.attachments.length, 1);
  assert.equal(message.attachments[0].content, payload.qrBuffer);
  assert.equal(result.mode, 'brevo');
  assert.equal(result.messageId, 'accepted-2');
  assert.deepEqual(service.getOutbox(), []);
  let sent = false;
  const broken = new MailService(config, { mode: 'brevo', send: async () => { sent = true; } },
    { put: async () => { throw new Error('storage unavailable'); } });
  await assert.rejects(broken.sendBatchCompletionEmail(payload));
  assert.equal(sent, false, 'do not send a broken public QR when storage fails');
});

test('mock retains the local CID/download behavior without touching storage', async () => {
  const service = new MailService(config, new MockMailProvider(), {
    put: async () => { throw new Error('must not call real storage'); },
  });
  await service.sendBatchCompletionEmail(payload);
  const [record] = service.getOutbox();
  assert.equal(record.mode, 'mock'); assert.equal(record.attachments.length, 2);
  assert.ok(record.html.includes('cid:vcraft-qr-code'));
  assert.equal(service.isConfigured(), false);
  service.clearOutbox();
  assert.deepEqual(service.getOutbox(), []);
});
