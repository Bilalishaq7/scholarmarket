"use client";

import { FaTimes } from "react-icons/fa";
import TransactionStatusPanel from "@/components/transactions/TransactionStatusPanel";
import TrustlineGate from "@/components/TrustlineGate";
import CheckoutBalanceSummary from "./CheckoutBalanceSummary";

export default function CheckoutFormStep({
  materialTitle,
  materialCreator,
  checkout,
  onClose,
}) {
  const {
    address,
    email,
    setEmail,
    selectedAsset,
    setSelectedAsset,
    supportedAssets,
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
    activeTransaction,
    clearTransaction,
    isProcessing,
    handlePay,
  } = checkout;

  return (
    <div
      data-testid="checkout-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Complete payment to unlock"
      className="relative w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"
    >
      <button
        type="button"
        data-testid="checkout-modal-close"
        onClick={onClose}
        className="absolute right-4 top-4 rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        aria-label="Close checkout"
      >
        <FaTimes />
      </button>

      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-400">
          Access request
        </p>
        <h2 className="mt-1 text-2xl font-bold text-slate-900">
          Complete payment to unlock
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          We will create a pending access request first. The material unlocks only after
          payment is confirmed.
        </p>
      </div>

      {materialTitle ? (
        <div className="mb-4 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
          <p className="text-sm font-semibold text-slate-900">{materialTitle}</p>
          {materialCreator ? (
            <p className="mt-1 text-xs text-slate-500">by {materialCreator}</p>
          ) : null}
        </div>
      ) : null}

      <div data-testid="checkout-form">
        <div className="mb-4">
          <label className="mb-2 block text-xs font-semibold text-slate-600">
            EMAIL ADDRESS
          </label>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="Enter your email"
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div className="mb-4">
          <label className="mb-2 block text-xs font-semibold text-slate-600">
            PAYMENT ASSET
          </label>
          <select
            value={selectedAsset.code}
            onChange={(event) =>
              setSelectedAsset(
                supportedAssets.find(
                  (assetOption) => assetOption.code === event.target.value
                ) || supportedAssets[0]
              )
            }
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-100"
          >
            {supportedAssets.map((assetOption) => (
              <option key={assetOption.code} value={assetOption.code}>
                {assetOption.label}
              </option>
            ))}
          </select>
        </div>

        <CheckoutBalanceSummary
          address={address}
          selectedAsset={selectedAsset}
          quote={quote}
          quoteLoading={quoteLoading}
          quoteError={quoteError}
          onRefreshQuote={refreshQuote}
          required={required}
          balanceStatus={balanceStatus}
          availableBalance={availableBalance}
          hasSufficientFunds={hasSufficientFunds}
          balanceLoading={balanceLoading}
          balanceUnknown={balanceUnknown}
        />

        <TransactionStatusPanel
          transaction={activeTransaction}
          onRetry={handlePay}
          onClear={clearTransaction}
        />

        {trustlineNeeded ? (
          <TrustlineGate
            address={address}
            assetCode={selectedAsset.code}
            issuerAddress={issuerForTrustline}
            onConfirmed={handleTrustlineConfirmed}
            onCancel={handleTrustlineCancel}
          />
        ) : (
          <button
            type="button"
            onClick={handlePay}
            disabled={
              isProcessing ||
              quoteLoading ||
              !quote ||
              balanceLoading ||
              hasSufficientFunds === false
            }
            className="mt-5 w-full rounded-2xl bg-blue-600 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
          >
            {isProcessing ? "Processing..." : "Pay and unlock access"}
          </button>
        )}
      </div>
    </div>
  );
}
