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

  return (
    <div className="quantum-grid min-h-screen flex flex-col">
      <TopBar currentPath={path} navigate={navigate} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">{content}</main>
      <footer className="border-t border-slate-800/70 bg-[#070B14]/85 py-5 text-center text-xs text-slate-500">
        Q-Gate — Post-Quantum Payment Gateway on QoreChain (powered by{" "}
        <code className="text-slate-300">QorePayGuard.sol</code>) · qorechain-diana Testnet (EVM
        9800)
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
