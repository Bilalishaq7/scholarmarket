import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  verifyWalletAddressMatch,
  getAddressMismatchCount,
  incrementAddressMismatchCount,
  clearAddressMismatchCount,
} from "../checkoutService.js";
import * as redisModule from "../../cache/redis.js";

// Mock Redis cache functions
vi.mock("../../cache/redis.js", () => ({
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  cacheDel: vi.fn(),
}));

describe("verifyWalletAddressMatch", () => {
  const validAddress =
    "GBUQWP3BOUZX34ULNQG23RQ6F4BVWV3JJ2WMCVZJB5JSKVZVLGAOHX5G";
  const differentAddress =
    "GDUTHCF37UX32EMANXIL2WOOVEDP47GHBOENQWQV4D7VLWKX2VIDZ6U";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return valid: true when addresses match", async () => {
    const result = await verifyWalletAddressMatch({
      sessionAddress: validAddress,
      payloadAddress: validAddress,
      sessionId: "test-session-1",
    });

    expect(result.valid).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(result.clearSession).toBeUndefined();
  });

  it("should handle address case insensitivity", async () => {
    const result = await verifyWalletAddressMatch({
      sessionAddress: validAddress.toLowerCase(),
      payloadAddress: validAddress.toUpperCase(),
      sessionId: "test-session-1",
    });

    expect(result.valid).toBe(true);
  });

  it("should return valid: false with reason on mismatch", async () => {
    // First mismatch
    vi.mocked(redisModule.cacheGet).mockResolvedValueOnce(null);
    vi.mocked(redisModule.cacheSet).mockResolvedValueOnce(undefined);

    const result = await verifyWalletAddressMatch({
      sessionAddress: validAddress,
      payloadAddress: differentAddress,
      sessionId: "test-session-2",
    });

    expect(result.valid).toBe(false);
    expect(result.reason).toBe("address_mismatch");
    expect(result.warnings).toBe(1);
    expect(result.clearSession).toBeUndefined();
  });

  it("should track warnings across calls", async () => {
    // First mismatch: counter is 0, increments to 1
    vi.mocked(redisModule.cacheGet).mockResolvedValueOnce(0);
    vi.mocked(redisModule.cacheSet).mockResolvedValueOnce(undefined);

    const result1 = await verifyWalletAddressMatch({
      sessionAddress: validAddress,
      payloadAddress: differentAddress,
      sessionId: "test-session-3",
    });

    expect(result1.warnings).toBe(1);
    expect(result1.clearSession).toBeUndefined();

    // Second mismatch: counter is 1, increments to 2 (threshold)
    vi.mocked(redisModule.cacheGet).mockResolvedValueOnce(1);
    vi.mocked(redisModule.cacheSet).mockResolvedValueOnce(undefined);
    vi.mocked(redisModule.cacheDel).mockResolvedValueOnce(undefined);

    const result2 = await verifyWalletAddressMatch({
      sessionAddress: validAddress,
      payloadAddress: differentAddress,
      sessionId: "test-session-3",
    });

    expect(result2.warnings).toBe(2);
    expect(result2.clearSession).toBe(true);
  });

  it("should clear counter on success after mismatch", async () => {
    // First call: mismatch, counter becomes 1
    vi.mocked(redisModule.cacheGet).mockResolvedValueOnce(0);
    vi.mocked(redisModule.cacheSet).mockResolvedValueOnce(undefined);

    await verifyWalletAddressMatch({
      sessionAddress: validAddress,
      payloadAddress: differentAddress,
      sessionId: "test-session-4",
    });

    // Reset mocks for next call
    vi.clearAllMocks();

    // Second call: success, should clear counter
    vi.mocked(redisModule.cacheDel).mockResolvedValueOnce(undefined);

    const result = await verifyWalletAddressMatch({
      sessionAddress: validAddress,
      payloadAddress: validAddress,
      sessionId: "test-session-4",
    });

    expect(result.valid).toBe(true);
    expect(redisModule.cacheDel).toHaveBeenCalled();
  });

  it("should handle missing addresses", async () => {
    const result = await verifyWalletAddressMatch({
      sessionAddress: "",
      payloadAddress: validAddress,
      sessionId: "test-session-5",
    });

    expect(result.valid).toBe(false);
    expect(result.reason).toBe("missing_address");
  });

  it("should use fallback when sessionId is not provided", async () => {
    vi.mocked(redisModule.cacheGet).mockResolvedValueOnce(null);
    vi.mocked(redisModule.cacheSet).mockResolvedValueOnce(undefined);

    const result = await verifyWalletAddressMatch({
      sessionAddress: validAddress,
      payloadAddress: differentAddress,
      sessionId: null,
    });

    expect(result.valid).toBe(false);
    // Counter should not be incremented, so warnings should be 0
    expect(result.warnings).toBe(0);
  });
});

describe("getAddressMismatchCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return 0 when no key exists", async () => {
    vi.mocked(redisModule.cacheGet).mockResolvedValueOnce(null);

    const count = await getAddressMismatchCount("test-session");

    expect(count).toBe(0);
  });

  it("should return the stored count", async () => {
    vi.mocked(redisModule.cacheGet).mockResolvedValueOnce(3);

    const count = await getAddressMismatchCount("test-session");

    expect(count).toBe(3);
  });

  it("should return 0 for null sessionId", async () => {
    const count = await getAddressMismatchCount(null);

    expect(count).toBe(0);
    expect(redisModule.cacheGet).not.toHaveBeenCalled();
  });
});

describe("incrementAddressMismatchCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should increment the counter", async () => {
    vi.mocked(redisModule.cacheGet).mockResolvedValueOnce(2);
    vi.mocked(redisModule.cacheSet).mockResolvedValueOnce(undefined);

    const result = await incrementAddressMismatchCount("test-session");

    expect(result).toBe(3);
    expect(redisModule.cacheSet).toHaveBeenCalledWith(
      "checkout:address_mismatch:test-session",
      3,
      3600,
    );
  });

  it("should start at 0 and increment to 1", async () => {
    vi.mocked(redisModule.cacheGet).mockResolvedValueOnce(null);
    vi.mocked(redisModule.cacheSet).mockResolvedValueOnce(undefined);

    const result = await incrementAddressMismatchCount("test-session");

    expect(result).toBe(1);
  });

  it("should return 0 for null sessionId", async () => {
    const result = await incrementAddressMismatchCount(null);

    expect(result).toBe(0);
    expect(redisModule.cacheSet).not.toHaveBeenCalled();
  });
});

describe("clearAddressMismatchCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should delete the counter key", async () => {
    vi.mocked(redisModule.cacheDel).mockResolvedValueOnce(undefined);

    await clearAddressMismatchCount("test-session");

    expect(redisModule.cacheDel).toHaveBeenCalledWith(
      "checkout:address_mismatch:test-session",
    );
  });

  it("should handle null sessionId gracefully", async () => {
    await clearAddressMismatchCount(null);

    expect(redisModule.cacheDel).not.toHaveBeenCalled();
  });
});
