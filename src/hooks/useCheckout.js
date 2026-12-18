"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useWallet } from "@/hooks/useWallet";
import { useCreatePurchase, useStartAccessRequest } from "@/hooks/api/usePurchases";
import { ACCEPTED_ASSET, NATIVE_ASSET, getExplorerTxUrl } from "@/lib/config/chain";
import { TransactionStatus } from "@/lib/transactions/transaction";
import { useTransactionCenter } from "@/providers/TransactionProvider";
import { useStellarTransaction } from "@/hooks/useStellarTransaction";
import { fetchBalances, findAssetBalance } from "@/lib/wallet/balance";

/**
 * Stellar accounts must hold a minimum base reserve (1 XLM base + 0.5 XLM per
 * subentry). We reserve 1.5 XLM so the available balance reflects spendable XLM.
 */
export const XLM_MIN_RESERVE = 1.5;

export const SUPPORTED_ASSETS = [
  { code: ACCEPTED_ASSET, issuer: null, label: `Stellar ${ACCEPTED_ASSET}` },
];

export const CHECKOUT_STATES = {
  IDLE: "idle",
  BUILDING: "building",
  SIGNING: "signing",
  SUBMITTING: "submitting",
  DONE: "done",
  ERROR: "error",
};

const PHASE_TO_RECEIPT_STATUS = {
  [CHECKOUT_STATES.IDLE]: "idle",
  [CHECKOUT_STATES.BUILDING]: "signing",
  [CHECKOUT_STATES.SIGNING]: "signing",
  [CHECKOUT_STATES.SUBMITTING]: "confirming",
  [CHECKOUT_STATES.DONE]: "success",
  [CHECKOUT_STATES.ERROR]: "error",
};

export function useWalletBalance({ address, assetCode, assetIssuer, required }) {
  const [status, setStatus] = useState("idle");
  const [available, setAvailable] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!address) {
      setStatus("idle");
      setAvailable(null);
      return undefined;
    }

    let cancelled = false;
    setStatus("loading");

    fetchBalances(address)
      .then((result) => {
        if (cancelled) return;
        if (result.status === "unfunded") {
          setStatus("unfunded");
          setAvailable(0);
          return;
        }
        const { balances, native } = result.snapshot;
        let spendable;
        if (assetCode === NATIVE_ASSET || !assetCode) {
          spendable = Math.max(0, parseFloat(native.balance) - XLM_MIN_RESERVE);
        } else {
          spendable = parseFloat(findAssetBalance(balances, assetCode, assetIssuer) ?? "0");
        }
        setAvailable(spendable);
        setStatus("loaded");
      })
      .catch(() => {
        if (cancelled) return;
        setStatus("error");
        setAvailable(null);
      });

    return () => {
      cancelled = true;
    };
  }, [address, assetCode, assetIssuer, refreshTick]);

  const hasSufficientFunds = useMemo(() => {
    if (available === null || required === null || required === undefined) return null;
    return available >= required;
  }, [available, required]);

  const refresh = useCallback(() => setRefreshTick((tick) => tick + 1), []);

  return { status, available, hasSufficientFunds, refresh };
}

export function useQuote(materialId, asset, price) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [quote, setQuote] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!materialId || !asset) return undefined;

    const loadingTimer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
    }, 0);

    const timeout = window.setTimeout(() => {
      const parsedPrice = Number.parseFloat(price || 0);

      if (Number.isNaN(parsedPrice)) {
        setError(new Error("Invalid material price"));
        setQuote(null);
      } else {
        setQuote({
          amount: parsedPrice.toFixed(2),
          asset: asset.code,
          fee: asset.code === "XLM" ? "0.10" : "0.05",
        });
      }

      setLoading(false);
    }, 350);

    return () => {
      window.clearTimeout(loadingTimer);
      window.clearTimeout(timeout);
    };
  }, [materialId, asset, price, refreshKey]);

  const refresh = useCallback(() => setRefreshKey((current) => current + 1), []);

  return { loading, error, quote, refresh };
}

/**
 * Checkout state machine hook:
 * idle -> building -> signing -> submitting -> done | error
 */
export function useCheckout({
  materialId,
  materialTitle,
  materialCreator,
  price,
  onAccessUpdated,
}) {
  const { address } = useWallet();
  const createPurchaseMutation = useCreatePurchase();
  const startAccessRequestMutation = useStartAccessRequest();
  const {
    activeTransaction,
    beginTransaction,
    markStatus,
    confirmTransaction,
    failTransaction,
    clearTransaction,
    pushOptimisticToast,
  } = useTransactionCenter();
  const { execute: executeStellarTx } = useStellarTransaction();

  const [phase, setPhase] = useState(CHECKOUT_STATES.IDLE);
  const [showWallet, setShowWallet] = useState(false);
  const [email, setEmail] = useState("");
  const [selectedAsset, setSelectedAsset] = useState(SUPPORTED_ASSETS[0]);
  const [receipt, setReceipt] = useState(null);
  const [checkoutError, setCheckoutError] = useState(null);
  const [downloadError, setDownloadError] = useState(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [trustlineNeeded, setTrustlineNeeded] = useState(false);
  const [issuerForTrustline, setIssuerForTrustline] = useState(null);

  const {
    loading: quoteLoading,
    error: quoteError,
    quote,
    refresh: refreshQuote,
  } = useQuote(materialId, selectedAsset, price);

  const required = useMemo(() => {
    if (!quote) return null;
    return parseFloat(quote.amount) + parseFloat(quote.fee || 0);
  }, [quote]);

  const {
    status: balanceStatus,
    available: availableBalance,
    hasSufficientFunds,
    refresh: refreshBalance,
  } = useWalletBalance({
    address,
    assetCode: selectedAsset?.code ?? ACCEPTED_ASSET,
    assetIssuer: selectedAsset?.issuer ?? null,
    required,
  });

  const balanceLoading = balanceStatus === "loading";
  const balanceUnknown = balanceStatus === "idle" || balanceStatus === "error";
  const receiptStatus = PHASE_TO_RECEIPT_STATUS[phase] ?? "idle";
  const isReceiptVisible = phase !== CHECKOUT_STATES.IDLE;
  const isProcessing =
    phase === CHECKOUT_STATES.BUILDING ||
    phase === CHECKOUT_STATES.SIGNING ||
    phase === CHECKOUT_STATES.SUBMITTING ||
    createPurchaseMutation.isPending ||
    startAccessRequestMutation.isPending;

  const explorerHint = useMemo(
    () =>
      receipt?.transactionHash
        ? getExplorerTxUrl(receipt.transactionHash)
        : activeTransaction.explorerUrl,
    [activeTransaction.explorerUrl, receipt?.transactionHash]
  );

  const resetCheckout = useCallback(() => {
    setShowWallet(false);
    setPhase(CHECKOUT_STATES.IDLE);
    setReceipt(null);
    setCheckoutError(null);
    setDownloadError(null);
    setIsDownloading(false);
    setTrustlineNeeded(false);
    setIssuerForTrustline(null);
    createPurchaseMutation.reset();
    startAccessRequestMutation.reset();
    clearTransaction();
  }, [clearTransaction, createPurchaseMutation, startAccessRequestMutation]);

  const handleDownload = useCallback(async () => {
    if (!materialId || !address) return;

    setIsDownloading(true);
    setDownloadError(null);

    try {
      const params = new URLSearchParams({ materialId, buyerAddress: address });
      const response = await fetch(`/api/download?${params.toString()}`);
      const payload = await response.json();

      if (!response.ok) {
        throw new Error(payload?.detail || payload?.error || "Unable to request file decryption.");
      }

      if (payload.fileUrl) {
        window.open(payload.fileUrl, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Unable to request file decryption.");
    } finally {
      setIsDownloading(false);
    }
  }, [address, materialId]);

  const handlePay = useCallback(async () => {
    if (!address) {
      setShowWallet(true);
      beginTransaction({
        scope: "purchase",
        title: "Wallet required",
        message: "Connect your wallet to request access and complete payment.",
      });
      return;
    }

    const amount = quote?.amount || price;
    const asset = quote?.asset || selectedAsset.code;

    setCheckoutError(null);
    setDownloadError(null);
    setReceipt({
      itemName: materialTitle || `Material #${materialId}`,
      creator: materialCreator,
      transactionHash: null,
      totalAmount: amount,
      currency: asset,
      totalFee: quote?.fee || "0.00",
      purchasedAt: new Date().toISOString(),
    });
    setPhase(CHECKOUT_STATES.BUILDING);

    try {
      beginTransaction({
        scope: "purchase",
        title: "Signing checkout",
        message: "Building the payment transaction\u2026",
      });

      const xdrResponse = await fetch("/api/checkout/build-xdr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ buyerAddress: address, amount, asset }),
      });

      if (!xdrResponse.ok) {
        const errBody = await xdrResponse.json().catch(() => ({}));
        if (errBody.code === "missing_trustline") {
          setIssuerForTrustline(errBody.issuer ?? null);
          setTrustlineNeeded(true);
          setPhase(CHECKOUT_STATES.IDLE);
          clearTransaction();
          return;
        }
        throw new Error(errBody.detail || errBody.error || "Failed to build payment transaction");
      }

      const { unsignedXdr, explorerBaseUrl } = await xdrResponse.json();

      setPhase(CHECKOUT_STATES.SIGNING);
      markStatus(TransactionStatus.Signing, {
        title: "Signing checkout",
        message: "Approve the Stellar checkout in your wallet.",
      });

      const { hash: txHash } = await executeStellarTx(unsignedXdr, {
        description: "Checkout",
        explorerBaseUrl,
      });

      setPhase(CHECKOUT_STATES.SUBMITTING);
      setReceipt((current) => ({ ...current, transactionHash: txHash }));

      markStatus(TransactionStatus.PendingConfirmation, {
        txHash,
        title: "Confirming checkout",
        message: "The payment is being confirmed before access is granted.",
        explorerUrl: getExplorerTxUrl(txHash),
      });

      pushOptimisticToast({
        txHash,
        description: "Checkout",
        explorerBaseUrl,
      });

      await startAccessRequestMutation.mutateAsync({
        materialId,
        buyerAddress: address,
        email,
        amount,
        asset,
      });

      const result = await createPurchaseMutation.mutateAsync({
        materialId,
        buyerAddress: address,
        transactionHash: txHash,
        signedXdr: null,
        email,
        amount,
        asset,
      });

      const confirmedHash = result?.purchase?.transactionHash || result?.transactionHash || txHash;
      const confirmedAt =
        result?.purchase?.confirmedAt || result?.purchase?.createdAt || new Date().toISOString();

      setReceipt((current) => ({
        ...current,
        transactionHash: confirmedHash,
        purchasedAt: confirmedAt,
      }));
      setPhase(CHECKOUT_STATES.DONE);
      onAccessUpdated?.();
      refreshBalance();

      confirmTransaction({
        txHash: confirmedHash,
        title: "Access granted",
        message: "Payment is complete and this material is now unlocked.",
        explorerUrl: getExplorerTxUrl(confirmedHash),
      });
    } catch (err) {
      const error = err instanceof Error ? err : new Error("Purchase failed. Please try again.");
      setCheckoutError(error);
      setPhase(CHECKOUT_STATES.ERROR);
      onAccessUpdated?.();
      failTransaction(error, {
        title: "Purchase incomplete",
        message: error.message || "Payment did not complete, so access was not granted.",
        retryable: true,
      });
    }
  }, [
    address,
    beginTransaction,
    clearTransaction,
    confirmTransaction,
    createPurchaseMutation,
    email,
    executeStellarTx,
    failTransaction,
    markStatus,
    materialCreator,
    materialId,
    materialTitle,
    onAccessUpdated,
    price,
    pushOptimisticToast,
    quote?.amount,
    quote?.asset,
    quote?.fee,
    refreshBalance,
    selectedAsset.code,
    startAccessRequestMutation,
  ]);

  const handleWalletModalClose = useCallback(() => {
    setShowWallet(false);
    if (!address && activeTransaction.status === TransactionStatus.WaitingWallet) {
      failTransaction(new Error("Wallet connection required"), {
        title: "Wallet connection required",
        message: "Connect your wallet to complete this purchase.",
        retryable: true,
      });
    }
  }, [activeTransaction.status, address, failTransaction]);

  const handleTrustlineConfirmed = useCallback(() => {
    setTrustlineNeeded(false);
    setIssuerForTrustline(null);
    handlePay();
  }, [handlePay]);

  const handleTrustlineCancel = useCallback(() => {
    setTrustlineNeeded(false);
    setIssuerForTrustline(null);
    clearTransaction();
  }, [clearTransaction]);

  return {
    phase,
    receiptStatus,
    isReceiptVisible,
    isProcessing,
    address,
    showWallet,
    setShowWallet,
    handleWalletModalClose,
    email,
    setEmail,
    selectedAsset,
    setSelectedAsset,
    supportedAssets: SUPPORTED_ASSETS,
    quote,
    quoteLoading,
    quoteError,
    refreshQuote,
    required,
    balanceStatus,
    availableBalance,
    hasSufficientFunds,
    balanceLoading,
    balanceUnknown,
    trustlineNeeded,
    issuerForTrustline,
    handleTrustlineConfirmed,
    handleTrustlineCancel,
    receipt,
    explorerHint,
    checkoutError,
    isDownloading,
    downloadError,
    handleDownload,
    activeTransaction,
    clearTransaction,
    handlePay,
    resetCheckout,
  };
}
