"use client";

import { AnimatePresence, motion } from "framer-motion";
import CheckoutReceiptModal from "../../../../../components/modals/CheckoutReceiptModal";
import ConnectWalletModal from "./ConnectWalletModal";
import CheckoutFormStep from "./components/CheckoutFormStep";
import { useCheckout } from "@/hooks/useCheckout";

export default function BuyNowModal({
  isOpen,
  onClose,
  price,
  materialId,
  materialTitle,
  materialCreator,
  onAccessUpdated,
}) {
  const checkout = useCheckout({
    materialId,
    materialTitle,
    materialCreator,
    price,
    onAccessUpdated,
  });

  const handleClose = () => {
    checkout.resetCheckout();
    onClose();
  };

  return (
    <>
      <AnimatePresence>
        {isOpen && !checkout.isReceiptVisible ? (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.5 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[101] bg-black backdrop-blur-sm"
              onClick={handleClose}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 50 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 50 }}
              className="fixed inset-0 z-[102] flex items-center justify-center p-4"
            >
              <CheckoutFormStep
                materialTitle={materialTitle}
                materialCreator={materialCreator}
                checkout={checkout}
                onClose={handleClose}
              />
            </motion.div>
          </>
        ) : null}
      </AnimatePresence>

      <CheckoutReceiptModal
        isOpen={isOpen && checkout.isReceiptVisible}
        status={checkout.receiptStatus === "idle" ? "success" : checkout.receiptStatus}
        itemName={checkout.receipt?.itemName || materialTitle}
        transactionHash={checkout.receipt?.transactionHash}
        explorerUrl={checkout.explorerHint}
        totalFee={checkout.receipt?.totalFee || checkout.quote?.fee}
        totalAmount={checkout.receipt?.totalAmount || checkout.quote?.amount || price}
        currency={
          checkout.receipt?.currency || checkout.quote?.asset || checkout.selectedAsset.code
        }
        purchasedAt={checkout.receipt?.purchasedAt}
        errorMessage={checkout.checkoutError?.message}
        onClose={handleClose}
        onRetry={checkout.handlePay}
        onDownload={checkout.handleDownload}
        isDownloading={checkout.isDownloading}
        downloadError={checkout.downloadError}
      />

      <ConnectWalletModal
        isOpen={checkout.showWallet}
        onClose={checkout.handleWalletModalClose}
      />
    </>
  );
}
