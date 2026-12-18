"use client";

import Image from "next/image";
import { FaExclamationTriangle } from "react-icons/fa";
import { NATIVE_ASSET } from "@/lib/config/chain";
import { XLM_MIN_RESERVE } from "@/hooks/useCheckout";

export default function CheckoutBalanceSummary({
  address,
  selectedAsset,
  quote,
  quoteLoading,
  quoteError,
  onRefreshQuote,
  required,
  balanceStatus,
  availableBalance,
  hasSufficientFunds,
  balanceLoading,
  balanceUnknown,
}) {
  return (
    <>
      <div
        data-testid="checkout-summary"
        className="mb-5 flex flex-col gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
      >
        <span className="text-slate-600">You will pay</span>
        {quoteLoading ? (
          <span className="text-slate-400">Loading quote...</span>
        ) : quoteError ? (
          <span className="text-rose-500">Error loading quote</span>
        ) : quote ? (
          <div
            data-testid="checkout-total"
            className="flex items-center gap-2 font-semibold text-slate-900"
          >
            <Image src="/images/stellar.png" alt={selectedAsset.label} width={20} height={20} />
            <span data-testid="checkout-price">
              {quote.amount} {quote.asset}
            </span>
            {quote.fee ? <span className="text-xs text-slate-400">+{quote.fee} fee</span> : null}
          </div>
        ) : (
          <span className="text-slate-400">No quote available</span>
        )}
        <button
          type="button"
          onClick={onRefreshQuote}
          className="text-left text-xs font-medium text-blue-600 underline sm:text-right"
        >
          Refresh
        </button>
      </div>

      {address && quote ? (
        <div className="mb-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Your {selectedAsset.code} balance</span>
            {balanceLoading ? (
              <span className="text-slate-400">Checking…</span>
            ) : balanceUnknown ? (
              <span className="text-slate-400">—</span>
            ) : balanceStatus === "unfunded" ? (
              <span className="font-semibold text-rose-500">Account unfunded</span>
            ) : (
              <span
                className={`font-semibold ${
                  hasSufficientFunds === false ? "text-rose-500" : "text-slate-700"
                }`}
              >
                {availableBalance?.toFixed(4)} {selectedAsset.code}
                {selectedAsset.code === NATIVE_ASSET ? (
                  <span className="ml-1 font-normal text-slate-400">
                    (after {XLM_MIN_RESERVE} XLM reserve)
                  </span>
                ) : null}
              </span>
            )}
          </div>

          {hasSufficientFunds === false && !balanceLoading ? (
            <div
              role="alert"
              className="mt-2 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              <FaExclamationTriangle
                className="mt-0.5 shrink-0 text-rose-500"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">Insufficient funds</p>
                <p className="mt-0.5">
                  You need{" "}
                  <span className="font-bold">
                    {required?.toFixed(4)} {selectedAsset.code}
                  </span>{" "}
                  (price + fee) but your available balance is{" "}
                  <span className="font-bold">
                    {availableBalance?.toFixed(4)} {selectedAsset.code}
                  </span>
                  . Top up your wallet and try again.
                </p>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
