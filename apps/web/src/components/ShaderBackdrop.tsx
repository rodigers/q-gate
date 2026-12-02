import { useEffect, useState } from "react";
import { useTheme } from "../context/ThemeContext";
import Grainient from "./reactbits/Grainient";

function supportsWebGL2(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    return Boolean(gl);
  } catch {
    return false;
  }
}

export function ShaderBackdrop({
  variant = "hero",
}: {
  variant?: "hero" | "ambient";
}) {
  const { theme } = useTheme();
  const [canRenderGl, setCanRenderGl] = useState(false);

  useEffect(() => {
    setCanRenderGl(supportsWebGL2());
  }, []);

  const darkColors = ["#120f17", "#2a0f0a", "#9a3412", "#f97316", "#fed7aa"];
  const lightColors = ["#fafaf8", "#fff5ed", "#ffedd5", "#fdba74", "#ffffff"];

  const isLight = theme === "light";

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${
        variant === "ambient" ? "opacity-55" : "opacity-100"
      }`}
      aria-hidden="true"
    >
      {canRenderGl ? (
        <Grainient
          key={theme}
          colors={isLight ? lightColors : darkColors}
          speed={0.42}
          flow={0.45}
          scale={1.35}
          softness={0.62}
          silk={0.48}
          grainAmount={isLight ? 0.035 : 0.055}
          grainAnimated
          contrast={isLight ? 0.96 : 1.05}
          saturation={isLight ? 0.85 : 0.92}
          interactive
          stir={0.35}
          clickSwirl
          className="h-full w-full"
        />
      ) : (
        <div
          className="h-full w-full"
          style={{
            background: isLight
              ? "radial-gradient(ellipse 80% 60% at 70% 25%, rgba(253, 186, 116, 0.35), rgba(250, 250, 248, 0.95) 70%)"
              : "radial-gradient(ellipse 80% 60% at 70% 25%, rgba(154, 52, 18, 0.35), rgba(12, 12, 14, 0.98) 70%)",
          }}
        />
      )}

      {/* Readability Scrim (keeps navbar & hero typography >= 4.5:1 contrast) */}
      <div
        className="absolute inset-0"
        style={{
          background: isLight
            ? "linear-gradient(to bottom, rgba(250,250,248,0.58) 0%, rgba(250,250,248,0.22) 22%, rgba(250,250,248,0.28) 54%, rgba(250,250,248,0.86) 84%, rgba(250,250,248,1) 100%)"
            : "linear-gradient(to bottom, rgba(12,12,14,0.62) 0%, rgba(12,12,14,0.26) 22%, rgba(12,12,14,0.34) 52%, rgba(12,12,14,0.86) 82%, rgba(12,12,14,1) 100%)",
        }}
      />
    </div>
  );
}
