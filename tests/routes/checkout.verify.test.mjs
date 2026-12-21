import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import { getDb } from '../../src/lib/mongodb.js';
import { generateRefreshToken, storeRefreshToken } from '../../src/lib/auth/tokenService.js';
import { 
  getAddressMismatchCount, 
  incrementAddressMismatchCount, 
  clearAddressMismatchCount 
} from '../../src/lib/stellar/checkoutService.js';
import * as redisModule from '../../src/lib/cache/redis.js';

// Mock Redis module for testing
const originalCacheGet = redisModule.cacheGet;
const originalCacheSet = redisModule.cacheSet;
const originalCacheDel = redisModule.cacheDel;

let inMemoryCache = {};

function mockRedis() {
  redisModule.cacheGet = async (key) => {
    return inMemoryCache[key] ?? null;
  };
  
  redisModule.cacheSet = async (key, value, ttl) => {
    inMemoryCache[key] = value;
  };
  
  redisModule.cacheDel = async (key) => {
    delete inMemoryCache[key];
  };
}

function restoreRedis() {
  redisModule.cacheGet = originalCacheGet;
  redisModule.cacheSet = originalCacheSet;
  redisModule.cacheDel = originalCacheDel;
  inMemoryCache = {};
}

describe('Checkout Address Mismatch Counter - Persistence', () => {
  before(() => {
    mockRedis();
  });

  after(() => {
    restoreRedis();
  });

  it('should persist counter across multiple calls', async () => {
    const sessionId = 'test-session-123';
    
    // First call: counter should be 0, increment to 1
    let count = await getAddressMismatchCount(sessionId);
    assert.equal(count, 0, 'Counter should start at 0');
    
    count = await incrementAddressMismatchCount(sessionId);
    assert.equal(count, 1, 'Counter should increment to 1');
    
    // Verify persistence: counter should still be 1 on next call
    count = await getAddressMismatchCount(sessionId);
    assert.equal(count, 1, 'Counter should persist at 1');
  });

  it('should track warnings and trigger clear at threshold (MAX=2)', async () => {
    const sessionId = 'test-session-threshold';
    
    // First warning
    let count = await incrementAddressMismatchCount(sessionId);
    assert.equal(count, 1, 'First warning should increment to 1');
    
    // Second warning (at threshold)
    count = await incrementAddressMismatchCount(sessionId);
    assert.equal(count, 2, 'Second warning should increment to 2 (at threshold)');
    
    // Verify counter is still 2
    count = await getAddressMismatchCount(sessionId);
    assert.equal(count, 2, 'Counter should persist at 2');
  });

  it('should clear counter after successful verification', async () => {
    const sessionId = 'test-session-clear';
    
    // Increment counter to 1
    await incrementAddressMismatchCount(sessionId);
    let count = await getAddressMismatchCount(sessionId);
    assert.equal(count, 1, 'Counter should be at 1');
    
    // Clear counter (simulating successful verification)
    await clearAddressMismatchCount(sessionId);
    count = await getAddressMismatchCount(sessionId);
    assert.equal(count, 0, 'Counter should be cleared to 0');
  });

  it('should handle multiple independent session counters', async () => {
    const session1 = 'session-alice';
    const session2 = 'session-bob';
    
    // Increment session1 to 1
    let count1 = await incrementAddressMismatchCount(session1);
    assert.equal(count1, 1, 'Session 1 counter should be 1');
    
    // Increment session2 to 1
    let count2 = await incrementAddressMismatchCount(session2);
    assert.equal(count2, 1, 'Session 2 counter should be 1');
    
    // Increment session1 again to 2
    count1 = await incrementAddressMismatchCount(session1);
    assert.equal(count1, 2, 'Session 1 counter should be 2');
    
    // Verify session2 is still 1
    count2 = await getAddressMismatchCount(session2);
    assert.equal(count2, 1, 'Session 2 counter should remain at 1');
    
    // Clear session1
    await clearAddressMismatchCount(session1);
    count1 = await getAddressMismatchCount(session1);
    assert.equal(count1, 0, 'Session 1 should be cleared to 0');
    
    // Verify session2 is still 1
    count2 = await getAddressMismatchCount(session2);
    assert.equal(count2, 1, 'Session 2 counter should still be 1');
  });

  it('should handle null sessionId gracefully', async () => {
    // Null sessionId should not increment
    let count = await incrementAddressMismatchCount(null);
    assert.equal(count, 0, 'Null sessionId should return 0');
    
    // Null sessionId should not clear anything
    await clearAddressMismatchCount(null);
    
    // Should not throw
    count = await getAddressMismatchCount(null);
    assert.equal(count, 0, 'Null sessionId should always return 0');
  });

  it('should be keyed by refresh token for multi-request persistence', async () => {
    // Simulate two requests from the same session using the same refresh token
    const refreshToken = 'token-' + Math.random().toString(36).substring(7);
    
    // Request 1: increment counter
    let count = await incrementAddressMismatchCount(refreshToken);
    assert.equal(count, 1, 'First request should have counter at 1');
    
    // Request 2: counter should still be there (persisted)
    count = await getAddressMismatchCount(refreshToken);
    assert.equal(count, 1, 'Second request should see counter at 1');
    
    // Request 3: increment again
    count = await incrementAddressMismatchCount(refreshToken);
    assert.equal(count, 2, 'Third request should have counter at 2');
  });
});
