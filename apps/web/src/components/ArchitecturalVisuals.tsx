import { type ReactNode, useEffect, useRef, useState } from "react";

export function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: 0 | 1 | 2 | 3;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(
    () => typeof window === "undefined" || typeof IntersectionObserver === "undefined"
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const delayClass =
    delay === 1
      ? "reveal-delay-1"
      : delay === 2
        ? "reveal-delay-2"
        : delay === 3
          ? "reveal-delay-3"
          : "";

  return (
    <div ref={ref} className={`reveal ${delayClass} ${visible ? "is-visible" : ""} ${className}`}>
      {children}
    </div>
  );
}

/**
 * Faithful architectural wireframe elevation of the Q-Gate nested portal
 * with smooth stroke-draw entrance and subtle scroll-linked depth.
 */
export function ArchitecturalGateSvg({ scrollOffset = 0 }: { scrollOffset?: number }) {
  const outerShift = Math.min(scrollOffset * 0.03, 18);
  const innerShift = Math.min(scrollOffset * 0.06, 32);

  return (
    <svg
      viewBox="0 0 460 400"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Q-Gate Architectural Wireframe Portal"
      className="h-auto w-full select-none"
    >
      {/* Left Colonnade Wing */}
      <g
        stroke="#F4F4F2"
        strokeOpacity="0.82"
        strokeWidth="1.35"
        style={{ transform: `translateY(${outerShift * 0.4}px)`, transition: "transform 120ms linear" }}
      >
        <rect
          x="36"
          y="124"
          width="68"
          height="236"
          className="gate-line"
          style={{ ["--dash-len" as string]: "620", animationDelay: "120ms" }}
        />
        <line x1="70" y1="124" x2="70" y2="360" strokeOpacity="0.55" />
        {[156, 188, 220, 252, 284, 316].map((y, idx) => (
          <line
            key={`l-${y}`}
            x1="36"
            y1={y}
            x2="104"
            y2={y}
            strokeOpacity={idx === 4 ? "0.75" : "0.45"}
          />
        ))}
      </g>

      {/* Right Colonnade Wing */}
      <g
        stroke="#F4F4F2"
        strokeOpacity="0.82"
        strokeWidth="1.35"
        style={{ transform: `translateY(${outerShift * 0.4}px)`, transition: "transform 120ms linear" }}
      >
        <rect
          x="356"
          y="124"
          width="68"
          height="236"
          className="gate-line"
          style={{ ["--dash-len" as string]: "620", animationDelay: "180ms" }}
        />
        <line x1="390" y1="124" x2="390" y2="360" strokeOpacity="0.55" />
        {[156, 188, 220, 252, 284, 316].map((y, idx) => (
          <line
            key={`r-${y}`}
            x1="356"
            y1={y}
            x2="424"
            y2={y}
            strokeOpacity={idx === 4 ? "0.75" : "0.45"}
          />
        ))}
      </g>

      {/* Rear Stepped Crown */}
      <g
        stroke="#F4F4F2"
        strokeOpacity="0.7"
        strokeWidth="1.4"
        style={{ transform: `translateY(${outerShift * -0.3}px)`, transition: "transform 120ms linear" }}
      >
        <path
          d="M126 78V26H334V78"
          className="gate-line"
          style={{ ["--dash-len" as string]: "360", animationDelay: "80ms" }}
        />
        <path
          d="M154 78V48H306V78"
          strokeOpacity="0.55"
          className="gate-line"
          style={{ ["--dash-len" as string]: "260", animationDelay: "160ms" }}
        />
      </g>

      {/* Primary Monumental Outer Arch */}
      <g
        stroke="#F4F4F2"
        strokeWidth="1.7"
        style={{ transform: `translateY(${outerShift * 0.15}px)`, transition: "transform 120ms linear" }}
      >
        <path
          d="M104 360V78H356V360"
          className="gate-line"
          style={{ ["--dash-len" as string]: "840", animationDelay: "40ms" }}
        />
        <path
          d="M134 360V108H326V360"
          strokeOpacity="0.9"
          className="gate-line"
          style={{ ["--dash-len" as string]: "720", animationDelay: "140ms" }}
        />
        {/* Perspective Miters */}
        <line x1="104" y1="78" x2="174" y2="148" strokeOpacity="0.7" strokeWidth="1.3" />
        <line x1="356" y1="78" x2="286" y2="148" strokeOpacity="0.7" strokeWidth="1.3" />
        <line x1="134" y1="360" x2="174" y2="320" strokeOpacity="0.65" strokeWidth="1.3" />
        <line x1="326" y1="360" x2="286" y2="320" strokeOpacity="0.65" strokeWidth="1.3" />
      </g>

      {/* Inner Post-Quantum Sanctuary Aperture */}
      <g
        style={{ transform: `translateY(${innerShift * -0.18}px)`, transition: "transform 120ms linear" }}
      >
        <rect
          x="174"
          y="148"
          width="112"
          height="172"
          stroke="#F4F4F2"
          strokeWidth="1.6"
          className="gate-line"
          style={{ ["--dash-len" as string]: "600", animationDelay: "260ms" }}
        />
        <line x1="174" y1="320" x2="174" y2="360" stroke="#F4F4F2" strokeOpacity="0.45" strokeWidth="1.2" />
        <line x1="286" y1="320" x2="286" y2="360" stroke="#F4F4F2" strokeOpacity="0.45" strokeWidth="1.2" />
        <line x1="134" y1="320" x2="326" y2="320" stroke="#F4F4F2" strokeOpacity="0.5" strokeWidth="1.2" />
      </g>

      {/* Ground Datum Hairline */}
      <line x1="16" y1="360" x2="444" y2="360" stroke="#F4F4F2" strokeOpacity="0.35" strokeWidth="1" />

      {/* Signature Vermilion Keystone */}
      <rect x="225" y="143" width="10" height="10" fill="#EF4423" />
    </svg>
  );
}

/**
 * Minimalist architectural elevation for Dual-RPC Zero-Trust Verification.
 */
export function DualRpcMonolithSvg() {
  return (
    <svg
      viewBox="0 0 520 340"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Dual-RPC Parallel Verification Architecture"
      className="h-auto w-full select-none"
    >
      {/* Subtle architectural baseline */}
      <line x1="24" y1="290" x2="496" y2="290" stroke="#F4F4F2" strokeOpacity="0.25" strokeWidth="1" />

      {/* Node 1 Monolith */}
      <g stroke="#F4F4F2" strokeWidth="1.35">
        <rect x="52" y="54" width="110" height="236" strokeOpacity="0.9" />
        <rect x="68" y="72" width="78" height="218" strokeOpacity="0.45" />
        <line x1="52" y1="112" x2="162" y2="112" strokeOpacity="0.35" />
        <line x1="52" y1="170" x2="162" y2="170" strokeOpacity="0.6" />
        <line x1="52" y1="228" x2="162" y2="228" strokeOpacity="0.35" />
        <line x1="52" y1="54" x2="68" y2="72" strokeOpacity="0.5" />
        <line x1="162" y1="54" x2="146" y2="72" strokeOpacity="0.5" />
      </g>

      {/* Node 2 Monolith */}
      <g stroke="#F4F4F2" strokeWidth="1.35">
        <rect x="358" y="54" width="110" height="236" strokeOpacity="0.9" />
        <rect x="374" y="72" width="78" height="218" strokeOpacity="0.45" />
        <line x1="358" y1="112" x2="468" y2="112" strokeOpacity="0.35" />
        <line x1="358" y1="170" x2="468" y2="170" strokeOpacity="0.6" />
        <line x1="358" y1="228" x2="468" y2="228" strokeOpacity="0.35" />
        <line x1="358" y1="54" x2="374" y2="72" strokeOpacity="0.5" />
        <line x1="468" y1="54" x2="452" y2="72" strokeOpacity="0.5" />
      </g>

      {/* Horizontal Consensus Plane */}
      <line x1="162" y1="170" x2="358" y2="170" stroke="#F4F4F2" strokeOpacity="0.85" strokeWidth="1.35" />
      <line x1="162" y1="146" x2="358" y2="146" stroke="#F4F4F2" strokeOpacity="0.22" strokeWidth="1" strokeDasharray="3 5" />
      <line x1="162" y1="194" x2="358" y2="194" stroke="#F4F4F2" strokeOpacity="0.22" strokeWidth="1" strokeDasharray="3 5" />

      {/* Center Consensus Frame */}
      <rect x="234" y="144" width="52" height="52" fill="#141414" stroke="#F4F4F2" strokeWidth="1.4" />
      <rect x="254" y="164" width="12" height="12" fill="#EF4423" />

      {/* Architectural Labels */}
      <text
        x="107"
        y="314"
        textAnchor="middle"
        fill="#A1A1AA"
        fontSize="10"
        fontFamily="IBM Plex Mono, monospace"
        letterSpacing="0.08em"
      >
        NODE 01 · PRIMARY
      </text>
      <text
        x="260"
        y="314"
        textAnchor="middle"
        fill="#F4F4F2"
        fontSize="10"
        fontFamily="IBM Plex Mono, monospace"
        letterSpacing="0.08em"
      >
        CONSENSUS MATCH
      </text>
      <text
        x="413"
        y="314"
        textAnchor="middle"
        fill="#A1A1AA"
        fontSize="10"
        fontFamily="IBM Plex Mono, monospace"
        letterSpacing="0.08em"
      >
        NODE 02 · MIRROR
      </text>
    </svg>
  );
}
