import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function QrCodeBox({ value, size = 160 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: { dark: "#09090B", light: "#FAFAFA" },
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
        className="flex items-center justify-center rounded-lg border border-[#232329] bg-[#111114] text-xs text-zinc-500"
        style={{ width: size, height: size }}
      >
        Generating...
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt="Q-Gate Payment QR Code"
      width={size}
      height={size}
      className="rounded-lg border border-[#27272A] bg-white p-1"
    />
  );
}
