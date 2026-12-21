# IPFS Gateway Health Checking and Fallback Service

## Overview

This implementation adds multi-gateway health monitoring and automatic fallback logic to prevent content unavailability due to single IPFS gateway or pinning provider downtime.

## Architecture

### Components

1. **ipfsManager.js** - Core service providing:
   - Multi-gateway health checks (Pinata, IPFS.io, Cloudflare IPFS, Web3.Storage)
   - Periodic daemon for continuous monitoring
   - Gateway ranking by availability and response time
   - Fallback fetching with automatic retry
   - SHA-256 content hash verification
   - Fallback pinning to secondary providers

2. **initHealthCheck.js** - Initialization module for starting the daemon on server startup

3. **download-stream endpoint** - New streaming download route with:
   - Automatic gateway fallback
   - Hash verification before streaming
   - Rejection of corrupted files
   - Detailed audit logging

## Key Features

### Health Checking

- **Periodic Monitoring**: Runs health checks every 60 seconds (configurable)
- **Multi-Gateway Support**:
  - Pinata (primary pinning service)
  - IPFS.io (public gateway)
  - Cloudflare IPFS (public gateway)
  - Web3.Storage (secondary pinning service)
- **Health Scoring**: Composite score based on:
  - Response time (30% weight)
  - Availability (70% weight)
- **Caching**: Health results cached in Redis for 60 seconds

### Failover & Fallback

- **Automatic Retry**: Each gateway retried up to 3 times with exponential backoff
- **Gateway Rotation**: Requests route to healthiest gateway first
- **5-Second Timeout**: Per-gateway fetch timeout triggers fallback
- **Secondary Pinning**: Files re-pinned to Web3.Storage on primary gateway failure

### Content Verification

- **SHA-256 Hashing**: All retrieved files verified before streaming
- **Tamper Detection**: Corrupted or modified files rejected with 422 status
- **Hash Storage**: Material records store content hashes for verification

## API Usage

### Core Functions

```javascript
import {
  calculateSHA256,
  verifyFileIntegrity,
  fetchFromIPFS,
  pinToFallbackProvider,
  getGatewayHealth,
  startHealthCheckDaemon,
  refreshGatewayHealth,
} from '@/services/ipfsManager';

// Calculate file hash
const hash = calculateSHA256(fileBuffer);

// Verify integrity
if (!verifyFileIntegrity(buffer, expectedHash)) {
  throw new Error('File corrupted');
}

// Fetch with fallback and verification
const buffer = await retrieveFileWithFallback(cid, expectedHash);

// Get current gateway health
const health = await getGatewayHealth();
console.log(health.rankings); // Sorted by score

// Get gateways for specific use case
const gateways = await getGatewaysByUseCase('pin');

// Force health check refresh
await refreshGatewayHealth();
```

### Endpoints

#### Material Download (Streaming with Fallback)

```
GET /api/materials/download-stream/[id]
```

**Features**:
- Multi-gateway automatic fallback
- SHA-256 hash verification
- Returns file as stream
- Rejects corrupted files (422)
- 5-second timeout per gateway

**Response Headers**:
- `Content-Disposition`: Attachment with filename
- `X-Access-Source`: Access level (owner, free-public, purchased)
- `X-Revision`: Material revision identifier

**Error Codes**:
- `400`: Invalid material ID or missing wallet address
- `401`: Authentication required
- `403`: Access denied
- `404`: Material or file not found
- `422`: Content hash mismatch (file corrupted)
- `503`: All gateways failed

## Configuration

### Environment Variables

```env
# Primary gateway (Pinata)
NEXT_PUBLIC_GATEWAY_URL=https://gateway.pinata.cloud

# Pinata JWT (required for uploads)
PINATA_JWT=your_pinata_jwt

# Web3.Storage token (optional, for fallback pinning)
WEB3_STORAGE_TOKEN=your_web3_storage_token

# Redis cache (required)
REDIS_URL=redis://localhost:6379
```

### Customization

Health check interval (ms):
```javascript
startHealthCheckDaemon(120000); // 2 minutes
```

Gateway fetch timeout:
```javascript
fetchFromIPFS(cid, { timeout: 15000, maxRetries: 5 });
```

## Integration

### Server Startup

Call initialization in your Next.js app:

```javascript
// src/app/layout.js or similar
import { initIPFSHealthCheck } from '@/lib/ipfs/initHealthCheck';

export default function RootLayout({ children }) {
  // Server-side only
  if (typeof window === 'undefined') {
    initIPFSHealthCheck();
  }
  
  return (
    <html>
      {/* ... */}
    </html>
  );
}
```

### Material Records

Store content hash when uploading:

```javascript
const fileBuffer = await file.arrayBuffer();
const contentHash = calculateSHA256(Buffer.from(fileBuffer));

await db.collection('materials').updateOne(
  { _id: materialId },
  {
    $set: {
      contentHash,
      sha256Hash: contentHash,
    }
  }
);
```

### Download Links

Use the new streaming endpoint:

```javascript
// Old endpoint (URL only)
// GET /api/materials/download/[id]
// Returns: { downloadUrl, ... }

// New endpoint (streaming with fallback)
// GET /api/materials/download-stream/[id]
// Returns: file stream with auto-fallback
```

## Monitoring & Logging

All operations log to Pino logger with structured context:

```javascript
logger.info('[IPFS] Health check complete', {
  totalGateways: 4,
  healthyGateways: 3,
  rankings: [
    { gateway: 'Pinata', score: '0.95', available: true, responseTime: 250 },
    // ...
  ],
});
```

**Key Events**:
- `[IPFS] Health check complete` - Periodic health scan
- `[IPFS] File fetched successfully` - Successful download
- `[IPFS] Fetch failed` - Gateway failure attempt
- `[Download] File retrieval failed` - All gateways exhausted
- `[Download] Content hash mismatch` - Corrupted file detected

## Testing

Run the test suite:

```bash
npm run test:unit -- src/services/ipfsManager.test.js
```

**Test Coverage**:
- SHA-256 hashing correctness
- File integrity verification
- Gateway fallback logic
- Health check ranking
- Timeout handling
- Corrupted file detection

## Acceptance Criteria Verification

✅ **Primary gateway failure or timeout (5s) triggers seamless fallback**
- Implemented in `fetchFromIPFS()` with 5000ms timeout per gateway
- Automatic retry with exponential backoff
- Fallback to next healthy gateway in pool

✅ **Corrupted file hashes rejected before streaming**
- Implemented in `retrieveFileWithFallback()` and download-stream endpoint
- SHA-256 verification before response body sent
- Returns 422 on hash mismatch with audit log

✅ **Periodic background health checker**
- `startHealthCheckDaemon()` runs every 60 seconds
- Tests endpoints with well-known test CID
- Ranks gateways by availability + response time

✅ **Active healthy gateway rankings stored in cache**
- Redis cache stores health data for 60 seconds
- Includes response times and availability per gateway
- Used for intelligent gateway selection on fetch

✅ **Fallback pinning to secondary IPFS node**
- `pinToFallbackProvider()` pins to Web3.Storage on failure
- Requires `WEB3_STORAGE_TOKEN` environment variable
- Logged and tracked in audit events

## Performance Characteristics

- **Health Check**: ~200-500ms (parallel across 4 gateways)
- **File Fetch**: <5s timeout per gateway with 3 retries = max ~15s
- **Cache Hit**: <50ms (Redis lookup)
- **Hash Verification**: <100ms per MB of file
- **Memory**: ~1KB per gateway ranking (cached)

## Future Enhancements

- WebSocket health status updates to client
- Per-user gateway preference settings
- Geographic gateway selection
- Circuit breaker pattern for failing gateways
- Metrics dashboard (Prometheus)
- Automatic re-pinning on health degradation
