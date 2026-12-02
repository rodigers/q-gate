import { useCallback, useEffect, useState } from "react";
import { TopBar } from "./components/TopBar";
import { QorePayProvider } from "./context/QorePayContext";
import { CheckoutPage } from "./pages/CheckoutPage";
import { LandingPage } from "./pages/LandingPage";
import { MerchantPage } from "./pages/MerchantPage";
import { VaultPage } from "./pages/VaultPage";
import { VerifierPage } from "./pages/VerifierPage";

function useSpaPath(): [string, (path: string) => void] {
  const [path, setPath] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.pathname : "/"
  );

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (typeof window !== "undefined" && window.location.pathname !== nextPath) {
      window.history.pushState(null, "", nextPath);
      setPath(nextPath);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  return [path, navigate];
}

export function AppShell() {
  const [path, navigate] = useSpaPath();

  let content: JSX.Element;
  if (path === "/merchant") {
    content = <MerchantPage navigate={navigate} />;
  } else if (path.startsWith("/pay/")) {
    const invoiceId = decodeURIComponent(path.slice("/pay/".length));
    content = <CheckoutPage invoiceId={invoiceId} navigate={navigate} />;
  } else if (path === "/vault") {
    content = <VaultPage />;
  } else if (path === "/verify" || path === "/verify/") {
    content = <VerifierPage />;
  } else if (path.startsWith("/verify/")) {
    const id = decodeURIComponent(path.slice("/verify/".length));
    content = <VerifierPage initialQuery={id} />;
  } else {
    content = <LandingPage navigate={navigate} />;
  }

  const isLanding =
    path !== "/merchant" &&
    !path.startsWith("/pay/") &&
    path !== "/vault" &&
    path !== "/verify" &&
    !path.startsWith("/verify/");

  return (
    <div className="relative flex min-h-screen flex-col bg-[#111112] text-[#F4F4F2]">
      <div className="grain-overlay" aria-hidden="true" />
      <TopBar currentPath={path} navigate={navigate} />
      {isLanding ? (
        <main className="flex-1">{content}</main>
      ) : (
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">{content}</main>
      )}
      <footer className="border-t border-[#232329] bg-[#0E0E10] py-8 text-xs text-zinc-500">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <img src="/logo.svg" alt="" width={18} height={18} className="h-4.5 w-4.5 opacity-80" />
            <span>
              <strong className="font-semibold text-zinc-300">Q-Gate.</strong> — Post-Quantum
              Payment Gateway on QoreChain (powered by{" "}
              <code className="text-zinc-300">QorePayGuard.sol</code>)
            </span>
          </div>
          <div className="flex items-center gap-5 font-mono">
            <a
              href="https://github.com/rodigers/q-gate"
              target="_blank"
              rel="noreferrer"
              className="text-zinc-400 transition hover:text-white"
            >
              GitHub ↗
            </a>
            <span>qorechain-diana · EVM 9800</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function App(): JSX.Element {
  return (
    <QorePayProvider>
      <AppShell />
    </QorePayProvider>
  );
}
