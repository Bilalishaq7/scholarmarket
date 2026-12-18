import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useCheckout, CHECKOUT_STATES } from "@/hooks/useCheckout";

const mockWallet = { address: "GBUYER1234567890" };
const mockCreatePurchase = {
  isPending: false,
  mutateAsync: vi.fn(),
  reset: vi.fn(),
};
const mockStartAccessRequest = {
  isPending: false,
  mutateAsync: vi.fn(),
  reset: vi.fn(),
};
const mockTxCenter = {
  activeTransaction: { status: "idle", explorerUrl: null },
  beginTransaction: vi.fn(),
  markStatus: vi.fn(),
  confirmTransaction: vi.fn(),
  failTransaction: vi.fn(),
  clearTransaction: vi.fn(),
  pushOptimisticToast: vi.fn(),
};
const mockExecuteStellarTx = vi.fn();
const mockFetchBalances = vi.fn();

vi.mock("@/hooks/useWallet", () => ({
  useWallet: () => mockWallet,
}));

vi.mock("@/hooks/api/usePurchases", () => ({
  useCreatePurchase: () => mockCreatePurchase,
  useStartAccessRequest: () => mockStartAccessRequest,
}));

vi.mock("@/providers/TransactionProvider", () => ({
  useTransactionCenter: () => mockTxCenter,
}));

vi.mock("@/hooks/useStellarTransaction", () => ({
  useStellarTransaction: () => ({ execute: mockExecuteStellarTx }),
}));

vi.mock("@/lib/wallet/balance", () => ({
  fetchBalances: (...args) => mockFetchBalances(...args),
  findAssetBalance: (balances, code) =>
    balances.find((entry) => entry.asset_code === code)?.balance ?? "0",
}));

describe("useCheckout state machine", () => {
  const originalFetch = global.fetch;
  const originalOpen = window.open;

  beforeEach(() => {
    vi.clearAllMocks();
    mockWallet.address = "GBUYER1234567890";
    mockTxCenter.activeTransaction = { status: "idle", explorerUrl: null };
    mockFetchBalances.mockResolvedValue({
      status: "ok",
      snapshot: {
        native: { balance: "100.0000" },
        balances: [{ asset_code: "USDC", balance: "50.0000" }],
      },
    });
    mockStartAccessRequest.mutateAsync.mockResolvedValue({ status: "pending" });
    mockCreatePurchase.mutateAsync.mockResolvedValue({
      purchase: {
        transactionHash: "tx-confirmed-123",
        confirmedAt: "2026-12-01T12:00:00.000Z",
      },
    });
    mockExecuteStellarTx.mockResolvedValue({ hash: "tx-signed-123" });
    global.fetch = vi.fn();
    window.open = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    window.open = originalOpen;
  });

  it("starts in idle state and loads quote and spendable balance", async () => {
    const { result } = renderHook(() =>
      useCheckout({
        materialId: "mat-1",
        materialTitle: "Organic Chemistry",
        materialCreator: "Dr. Ada",
        price: 12,
      })
    );

    expect(result.current.phase).toBe(CHECKOUT_STATES.IDLE);
    expect(result.current.isReceiptVisible).toBe(false);

    await waitFor(() => {
      expect(result.current.quote).not.toBeNull();
    });

    expect(result.current.quote.amount).toBe("12.00");
    expect(result.current.balanceStatus).toBe("loaded");
    expect(result.current.hasSufficientFunds).toBe(true);
  });

  it("opens wallet modal and stays idle when wallet is not connected", async () => {
    mockWallet.address = null;
    const { result } = renderHook(() =>
      useCheckout({
        materialId: "mat-1",
        materialTitle: "Organic Chemistry",
        price: 12,
      })
    );

    await act(async () => {
      await result.current.handlePay();
    });

    expect(result.current.showWallet).toBe(true);
    expect(result.current.phase).toBe(CHECKOUT_STATES.IDLE);
    expect(mockTxCenter.beginTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Wallet required" })
    );
  });

  it("transitions through building -> signing -> submitting -> done on successful checkout", async () => {
    const observedPhases = [];
    let resolveBuild;
    let resolveSign;
    let resolvePurchase;

    global.fetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveBuild = () =>
            resolve({
              ok: true,
              json: async () => ({
                unsignedXdr: "UNSIGNED_XDR",
                explorerBaseUrl: "https://stellar.expert/explorer/testnet",
              }),
            });
        })
    );

    mockExecuteStellarTx.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSign = () => resolve({ hash: "tx-signed-abc" });
        })
    );

    mockCreatePurchase.mutateAsync.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePurchase = () =>
            resolve({
              purchase: {
                transactionHash: "tx-final-abc",
                confirmedAt: "2026-12-01T12:00:00.000Z",
              },
            });
        })
    );

    const onAccessUpdated = vi.fn();
    const { result } = renderHook(() =>
      useCheckout({
        materialId: "mat-1",
        materialTitle: "Organic Chemistry",
        materialCreator: "Dr. Ada",
        price: 12,
        onAccessUpdated,
      })
    );

    let payPromise;
    act(() => {
      payPromise = result.current.handlePay();
    });
    observedPhases.push(result.current.phase);
    expect(result.current.phase).toBe(CHECKOUT_STATES.BUILDING);

    await act(async () => {
      resolveBuild();
    });
    await waitFor(() => expect(result.current.phase).toBe(CHECKOUT_STATES.SIGNING));
    observedPhases.push(result.current.phase);

    await act(async () => {
      resolveSign();
    });
    await waitFor(() => expect(result.current.phase).toBe(CHECKOUT_STATES.SUBMITTING));
    observedPhases.push(result.current.phase);

    await act(async () => {
      resolvePurchase();
      await payPromise;
    });

    observedPhases.push(result.current.phase);
    expect(observedPhases).toEqual([
      CHECKOUT_STATES.BUILDING,
      CHECKOUT_STATES.SIGNING,
      CHECKOUT_STATES.SUBMITTING,
      CHECKOUT_STATES.DONE,
    ]);
    expect(result.current.receiptStatus).toBe("success");
    expect(result.current.receipt.transactionHash).toBe("tx-final-abc");
    expect(onAccessUpdated).toHaveBeenCalledTimes(1);
    expect(mockTxCenter.confirmTransaction).toHaveBeenCalledTimes(1);
  });

  it("activates trustline gate and returns to idle when build-xdr reports missing_trustline", async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      json: async () => ({
        code: "missing_trustline",
        issuer: "GISSUER123",
      }),
    });

    const { result } = renderHook(() =>
      useCheckout({
        materialId: "mat-1",
        materialTitle: "Organic Chemistry",
        price: 12,
      })
    );

    await act(async () => {
      await result.current.handlePay();
    });

    expect(result.current.phase).toBe(CHECKOUT_STATES.IDLE);
    expect(result.current.trustlineNeeded).toBe(true);
    expect(result.current.issuerForTrustline).toBe("GISSUER123");
    expect(mockTxCenter.clearTransaction).toHaveBeenCalled();
  });

  it("transitions to error state when signing fails and resets cleanly", async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ unsignedXdr: "UNSIGNED_XDR" }),
    });
    mockExecuteStellarTx.mockRejectedValue(new Error("User rejected signature"));

    const { result } = renderHook(() =>
      useCheckout({
        materialId: "mat-1",
        materialTitle: "Organic Chemistry",
        price: 12,
      })
    );

    await act(async () => {
      await result.current.handlePay();
    });

    expect(result.current.phase).toBe(CHECKOUT_STATES.ERROR);
    expect(result.current.receiptStatus).toBe("error");
    expect(result.current.checkoutError?.message).toBe("User rejected signature");
    expect(mockTxCenter.failTransaction).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.resetCheckout();
    });

    expect(result.current.phase).toBe(CHECKOUT_STATES.IDLE);
    expect(result.current.checkoutError).toBeNull();
    expect(result.current.receipt).toBeNull();
  });

  it("handles file download success and error paths", async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ fileUrl: "https://example.com/file.pdf" }),
    });

    const { result } = renderHook(() =>
      useCheckout({ materialId: "mat-1", price: 12 })
    );

    await act(async () => {
      await result.current.handleDownload();
    });

    expect(window.open).toHaveBeenCalledWith(
      "https://example.com/file.pdf",
      "_blank",
      "noopener,noreferrer"
    );
    expect(result.current.downloadError).toBeNull();

    global.fetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ detail: "Access denied" }),
    });

    await act(async () => {
      await result.current.handleDownload();
    });

    expect(result.current.downloadError).toBe("Access denied");
  });
});
