import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isPublicLeadCaptureRoute } from '../src/route-policy.js';

describe('HTTP public/private boundary', () => {
  it('allows only POST capture and no CRM reads in the public namespace', () => {
    assert.equal(isPublicLeadCaptureRoute('POST', '/api/v1/public/leads'), true);
    assert.equal(isPublicLeadCaptureRoute('GET', '/api/v1/public/leads'), false);
    assert.equal(
      isPublicLeadCaptureRoute('GET', '/api/v1/public/leads/arbitrary-id'),
      false,
    );
  });
});
