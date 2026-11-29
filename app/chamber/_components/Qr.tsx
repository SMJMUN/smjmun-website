"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function Qr({ text, size = 180, dark = "#18171C" }: { text: string; size?: number; dark?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(text, { margin: 1, width: size * 2, color: { dark, light: "#FFFFFF" }, errorCorrectionLevel: "M" })
      .then((u) => live && setSrc(u))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [text, size, dark]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} width={size} height={size} alt={`QR code for ${text}`} className="rounded-xl bg-white p-2" /> : <div style={{ width: size, height: size }} className="rounded-xl bg-white" />;
}

export function joinUrl(code: string) {
  if (typeof window === "undefined") return `/chamber/join?code=${code}`;
  return `${window.location.origin}/chamber/join?code=${code}`;
}
