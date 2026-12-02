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
      className="h-auto w-full select-none text-primary"
    >
      {/* Left Colonnade Wing */}
      <g
        stroke="currentColor"
        strokeOpacity="0.72"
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
        <line x1="70" y1="124" x2="70" y2="360" strokeOpacity="0.45" />
        {[156, 188, 220, 252, 284, 316].map((y, idx) => (
          <line
            key={`l-${y}`}
            x1="36"
            y1={y}
            x2="104"
            y2={y}
            strokeOpacity={idx === 4 ? "0.65" : "0.35"}
          />
        ))}
      </g>

      {/* Right Colonnade Wing */}
      <g
        stroke="currentColor"
        strokeOpacity="0.72"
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
        <line x1="390" y1="124" x2="390" y2="360" strokeOpacity="0.45" />
        {[156, 188, 220, 252, 284, 316].map((y, idx) => (
          <line
            key={`r-${y}`}
            x1="356"
            y1={y}
            x2="424"
            y2={y}
            strokeOpacity={idx === 4 ? "0.65" : "0.35"}
          />
        ))}
      </g>

      {/* Rear Stepped Crown */}
      <g
        stroke="currentColor"
        strokeOpacity="0.6"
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
          strokeOpacity="0.45"
          className="gate-line"
          style={{ ["--dash-len" as string]: "260", animationDelay: "160ms" }}
        />
      </g>

      {/* Primary Monumental Outer Arch */}
      <g
        stroke="currentColor"
        strokeWidth="1.75"
        style={{ transform: `translateY(${outerShift * 0.15}px)`, transition: "transform 120ms linear" }}
      >
        <path
          d="M104 360V78H356V360"
          className="gate-line"
          style={{ ["--dash-len" as string]: "840", animationDelay: "40ms" }}
        />
        <path
          d="M134 360V108H326V360"
          strokeOpacity="0.85"
          className="gate-line"
          style={{ ["--dash-len" as string]: "720", animationDelay: "140ms" }}
        />
        <line x1="104" y1="78" x2="174" y2="148" strokeOpacity="0.65" strokeWidth="1.3" />
        <line x1="356" y1="78" x2="286" y2="148" strokeOpacity="0.65" strokeWidth="1.3" />
        <line x1="134" y1="360" x2="174" y2="320" strokeOpacity="0.55" strokeWidth="1.3" />
        <line x1="326" y1="360" x2="286" y2="320" strokeOpacity="0.55" strokeWidth="1.3" />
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
          stroke="currentColor"
          strokeWidth="1.65"
          className="gate-line"
          style={{ ["--dash-len" as string]: "600", animationDelay: "260ms" }}
        />
        <line x1="174" y1="320" x2="174" y2="360" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
        <line x1="286" y1="320" x2="286" y2="360" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
        <line x1="134" y1="320" x2="326" y2="320" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
      </g>

      {/* Ground Datum Hairline */}
      <line x1="16" y1="360" x2="444" y2="360" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1" />

      {/* Signature Vermilion Keystone */}
      <rect x="225" y="143" width="10" height="10" rx="2" fill="#EF4423" />
    </svg>
  );
}

export function DualRpcMonolithSvg() {
  return (
    <svg
      viewBox="0 0 520 330"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Dual-RPC Parallel Verification Architecture"
      className="h-auto w-full select-none text-primary"
    >
      <line x1="24" y1="282" x2="496" y2="282" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1" />

      {/* Node 1 */}
      <g stroke="currentColor" strokeWidth="1.35">
        <rect x="52" y="52" width="110" height="230" rx="8" strokeOpacity="0.85" />
        <rect x="68" y="70" width="78" height="212" rx="4" strokeOpacity="0.38" />
        <line x1="52" y1="112" x2="162" y2="112" strokeOpacity="0.28" />
        <line x1="52" y1="168" x2="162" y2="168" strokeOpacity="0.55" />
        <line x1="52" y1="224" x2="162" y2="224" strokeOpacity="0.28" />
      </g>

      {/* Node 2 */}
      <g stroke="currentColor" strokeWidth="1.35">
        <rect x="358" y="52" width="110" height="230" rx="8" strokeOpacity="0.85" />
        <rect x="374" y="70" width="78" height="212" rx="4" strokeOpacity="0.38" />
        <line x1="358" y1="112" x2="468" y2="112" strokeOpacity="0.28" />
        <line x1="358" y1="168" x2="468" y2="168" strokeOpacity="0.55" />
        <line x1="358" y1="224" x2="468" y2="224" strokeOpacity="0.28" />
      </g>

      {/* Consensus Plane */}
      <line x1="162" y1="168" x2="358" y2="168" stroke="currentColor" strokeOpacity="0.75" strokeWidth="1.4" />
      <line x1="162" y1="144" x2="358" y2="144" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" strokeDasharray="3 5" />
      <line x1="162" y1="192" x2="358" y2="192" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" strokeDasharray="3 5" />

      {/* Center Consensus Badge */}
      <rect x="234" y="142" width="52" height="52" rx="12" fill="var(--bg-surface)" stroke="currentColor" strokeWidth="1.4" />
      <rect x="254" y="162" width="12" height="12" rx="3" fill="#EF4423" />

      <text x="107" y="308" textAnchor="middle" fill="var(--text-secondary)" fontSize="11" fontFamily="Inter, sans-serif" fontWeight="500">
        Primary Node
      </text>
      <text x="260" y="308" textAnchor="middle" fill="var(--text-primary)" fontSize="11" fontFamily="Inter, sans-serif" fontWeight="600">
        State Hash Match
      </text>
      <text x="413" y="308" textAnchor="middle" fill="var(--text-secondary)" fontSize="11" fontFamily="Inter, sans-serif" fontWeight="500">
        Mirror Node
      </text>
    </svg>
  );
}
