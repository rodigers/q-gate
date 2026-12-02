import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function QrCodeBox({ value, size = 164 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: { dark: "#e2e8f0", light: "#0b1120" },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-slate-700/60 bg-slate-900 text-xs text-slate-400"
        style={{ width: size, height: size }}
      >
        Generating QR...
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt="Payment Link QR Code"
      width={size}
      height={size}
      className="rounded-xl border border-slate-700/70 shadow-lg"
    />
  );
}
