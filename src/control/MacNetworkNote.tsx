import React from "react";
import type { RemoteInfo } from "../../shared/types";
import { useT } from "./ui";

// Settings › Remote control, on a Mac where macOS asks whether CallTime may use the local network
// (macOS 15 and newer; see electron/mac-network.js): what needs the access, what keeps working without it
// and where to allow it. While nothing is getting out to the local network, a warning says so first.
export function MacNetworkNote({ info }: { info: RemoteInfo | null }) {
  const t = useT();
  if (!info?.macLocalNetwork) return null;
  return (
    <div style={{ marginTop: 8 }}>
      {info.localNetworkBlocked && (
        <div role="alert" style={{ fontSize: 12, fontWeight: 700, color: "#f5b041", marginBottom: 6 }}>
          {t("remote.macBlocked")}
        </div>
      )}
      <div style={{ fontSize: 11, opacity: 0.45 }}>{t("remote.macNetwork")}</div>
    </div>
  );
}
