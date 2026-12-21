import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'crypto';
import {
  calculateSHA256,
  verifyFileIntegrity,
  fetchFromIPFS,
  pinToFallbackProvider,
  getGatewayHealth,
  refreshGatewayHealth,
  startHealthCheckDaemon,
} from './ipfsManager';

describe('IPFS Manager', () => {
  describe('calculateSHA256', () => {
    it('calculates correct SHA-256 hash', () => {
      const buffer = Buffer.from('test content');
      const hash = calculateSHA256(buffer);
      
      const expectedHash = crypto
        .createHash('sha256')
        .update('test content')
        .digest('hex');
      
      expect(hash).toBe(expectedHash);
    });

    it('produces different hashes for different content', () => {
      const hash1 = calculateSHA256(Buffer.from('content1'));
      const hash2 = calculateSHA256(Buffer.from('content2'));
      
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('verifyFileIntegrity', () => {
    it('returns true for matching hash', () => {
      const content = Buffer.from('test file');
      const hash = calculateSHA256(content);
      
      const result = verifyFileIntegrity(content, hash);
      expect(result).toBe(true);
    });

    it('returns false for mismatched hash', () => {
      const content = Buffer.from('test file');
      const wrongHash = calculateSHA256(Buffer.from('different content'));
      
      const result = verifyFileIntegrity(content, wrongHash);
      expect(result).toBe(false);
    });

    it('detects tampered content', () => {
      const originalContent = Buffer.from('original file');
      const hash = calculateSHA256(originalContent);
      
      const tamperedContent = Buffer.from('tampered file');
      const result = verifyFileIntegrity(tamperedContent, hash);
      
      expect(result).toBe(false);
    });
  });

  describe('fetchFromIPFS', () => {
    beforeEach(() => {
      global.fetch = vi.fn();
    });

    afterEach(() => {
      vi.clearAllMocks();
    });

    it('fetches file successfully from first gateway', async () => {
      const testContent = Buffer.from('test file content');
      
      global.fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        arrayBuffer: () => Promise.resolve(testContent.buffer),
      });

      const result = await fetchFromIPFS('QmTest123');
      
      expect(result).toEqual(testContent);
      expect(global.fetch).toHaveBeenCalled();
    });

    it('throws error for missing CID', async () => {
      await expect(fetchFromIPFS('')).rejects.toThrow('CID is required');
    });

    it('handles timeout gracefully', async () => {
      global.fetch.mockImplementationOnce(
        () =>
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Timeout')), 100)
          )
      );

      await expect(
        fetchFromIPFS('QmTest123', { timeout: 50, maxRetries: 1 })
      ).rejects.toThrow();
    });
  });

  describe('getGatewayHealth', () => {
    it('returns gateway health data', async () => {
      // Mock fetch for health checks
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        headers: new Map(),
      });

      const health = await getGatewayHealth();

      expect(health).toHaveProperty('timestamp');
      expect(health).toHaveProperty('rankings');
      expect(health).toHaveProperty('healthyGateways');
      expect(Array.isArray(health.rankings)).toBe(true);
    });

    it('includes response time in rankings', async () => {
      global.fetch = vi.fn().mockImplementation(
        () =>
          new Promise(resolve =>
            setTimeout(
              () =>
                resolve({
                  status: 200,
                  headers: new Map(),
                }),
              100
            )
          )
      );

      const health = await getGatewayHealth();
      const ranking = health.rankings[0];

      expect(ranking).toHaveProperty('responseTime');
      expect(typeof ranking.responseTime).toBe('number');
      expect(ranking.responseTime).toBeGreaterThanOrEqual(100);
    });
  });

  describe('startHealthCheckDaemon', () => {
    it('returns a stop function', () => {
      const stop = startHealthCheckDaemon(1000);
      expect(typeof stop).toBe('function');
      stop();
    });

    it('daemon runs periodically', async () => {
      vi.useFakeTimers();
      
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        headers: new Map(),
      });

      const stop = startHealthCheckDaemon(1000);
      
      // Advance timers
      await vi.advanceTimersByTimeAsync(2000);
      
      stop();
      vi.useRealTimers();
    });
  });

  describe('refreshGatewayHealth', () => {
    beforeEach(() => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        headers: new Map(),
      });
    });

    it('forces a fresh health check', async () => {
      const health = await refreshGatewayHealth();
      
      expect(health).toHaveProperty('rankings');
      expect(Array.isArray(health.rankings)).toBe(true);
    });
  });
});
