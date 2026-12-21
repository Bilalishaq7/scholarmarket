/**
 * Initializes the IPFS gateway health checking daemon on server startup.
 * This module should be imported in the Next.js app initialization.
 */

import { startHealthCheckDaemon } from '@/services/ipfsManager';
import { logger } from '@/lib/logger';

let daemonStopFn = null;

export function initIPFSHealthCheck() {
  if (typeof window !== 'undefined') {
    // Skip on client side
    return;
  }

  if (daemonStopFn) {
    logger.warn('[IPFS] Health check daemon already initialized');
    return;
  }

  try {
    daemonStopFn = startHealthCheckDaemon();
    logger.info('[IPFS] Health check daemon initialized on server startup');
  } catch (error) {
    logger.error('[IPFS] Failed to initialize health check daemon', {
      error: error.message,
    });
  }
}

export function stopIPFSHealthCheck() {
  if (daemonStopFn) {
    daemonStopFn();
    daemonStopFn = null;
  }
}
