import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  createEmailQueue,
  isValidRecipient,
  sanitizeEmailPayload,
} from '../../src/lib/emailQueue.js';

describe('sanitizeEmailPayload', () => {
  it('strips all ASCII control characters (including newlines and tabs) from header-bound fields', () => {
    const sanitized = sanitizeEmailPayload({
      subject: 'New Review\r\nBcc: attacker@evil.test\t\u0000\u001b\u007f',
      to: 'user@example.com\r\nCc: evil@example.com',
      from: 'no-reply@scholarmarket.local\n',
      name: 'Dr.\tAda\r\nLovelace\u0007',
      replyTo: 'support@scholarmarket.local\r\nX-Injected: 1',
      Subject: 'Case-insensitive\nHeader\tField',
    });

    assert.equal(sanitized.subject, 'New ReviewBcc: attacker@evil.test');
    assert.equal(sanitized.to, 'user@example.comCc: evil@example.com');
    assert.equal(sanitized.from, 'no-reply@scholarmarket.local');
    assert.equal(sanitized.name, 'Dr.AdaLovelace');
    assert.equal(sanitized.replyTo, 'support@scholarmarket.localX-Injected: 1');
    assert.equal(sanitized.Subject, 'Case-insensitiveHeaderField');
  });

  it('preserves newlines and tabs in body fields while dropping other control characters', () => {
    const sanitized = sanitizeEmailPayload({
      text: 'Line 1\n\tIndented line 2\r\nLine 3\u0000\u0007\u0008\u000b\u000c\u001b\u007f',
      reviewComment: 'Great notes!\n\nSuggestions:\n\t- Fix typo on page 2\u0001',
      revisionNotes: 'v2:\n\tAdded worked examples\r\n\tUpdated bibliography\u001f',
      disputeText: 'Reason:\nFile is corrupted\u0000\nPlease review.',
    });

    assert.equal(sanitized.text, 'Line 1\n\tIndented line 2\nLine 3');
    assert.equal(sanitized.reviewComment, 'Great notes!\n\nSuggestions:\n\t- Fix typo on page 2');
    assert.equal(sanitized.revisionNotes, 'v2:\n\tAdded worked examples\n\tUpdated bibliography');
    assert.equal(sanitized.disputeText, 'Reason:\nFile is corrupted\nPlease review.');
  });

  it('leaves non-string fields untouched and enforces the 10,000-character limit', () => {
    const longText = 'a\n'.repeat(6_000);
    const sanitized = sanitizeEmailPayload({
      count: 42,
      urgent: false,
      metadata: { id: 'abc' },
      text: longText,
    });

    assert.equal(sanitized.count, 42);
    assert.equal(sanitized.urgent, false);
    assert.deepEqual(sanitized.metadata, { id: 'abc' });
    assert.equal(sanitized.text.length, 10_000);
  });

  it('preserves multi-line body text and strips header control chars when enqueued', () => {
    const queue = createEmailQueue({ send: async () => {}, dryRun: true });
    const job = queue.enqueue('learner@example.com', {
      subject: 'Update\r\nInjected: yes',
      name: 'Learner\nName',
      text: 'Hello,\n\n\tHere are your notes.\u0000',
    });

    assert.equal(job.payload.subject, 'UpdateInjected: yes');
    assert.equal(job.payload.name, 'LearnerName');
    assert.equal(job.payload.text, 'Hello,\n\n\tHere are your notes.');
  });

  it('validates recipient addresses as before', () => {
    assert.equal(isValidRecipient('student@university.edu'), true);
    assert.equal(isValidRecipient('invalid-email'), false);
  });
});
