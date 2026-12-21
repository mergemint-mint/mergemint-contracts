import { shortenAddress } from "../utils/format";
import { CopyButton } from "./CopyButton";
import { useTranslation } from "../i18n";

interface WalletConnectButtonProps {
  address: string | null;
  onConnect: () => void;
  /** When provided, offers a WalletConnect option next to the default (Freighter) button. */
  onConnectWalletConnect?: () => void;
}

export function WalletConnectButton({
  address,
  onConnect,
  onConnectWalletConnect,
}: WalletConnectButtonProps) {
  const { t } = useTranslation();

  if (!address) {
    return (
      <>
        <button className="wallet-connect" onClick={onConnect}>
          {t("connect_wallet")}
        </button>
        {onConnectWalletConnect && (
          <button className="wallet-connect" onClick={onConnectWalletConnect}>
            WalletConnect
          </button>
        )}
      </>
    );
  }

  return (
    <span className="wallet-connect wallet-connect--connected">
      <span title={address}>{shortenAddress(address)}</span>
      <CopyButton value={address} />
    </span>
  );
}
