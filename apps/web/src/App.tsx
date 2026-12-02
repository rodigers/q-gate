import { useCallback, useEffect, useState } from "react";
import { TopBar } from "./components/TopBar";
import { QorePayProvider } from "./context/QorePayContext";
import { ThemeProvider } from "./context/ThemeContext";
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
      window.scrollTo?.({ top: 0, behavior: "smooth" });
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
    <div className="bg-canvas text-primary relative flex min-h-screen flex-col transition-colors duration-200">
      <TopBar currentPath={path} navigate={navigate} />
      {isLanding ? (
        <main key={path} className="flex-1 animate-page-enter">
          {content}
        </main>
      ) : (
        <main
          key={path}
          className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 animate-page-enter"
        >
          {content}
        </main>
      )}
      <footer className="border-t border-hairline bg-canvas-alt py-8 text-xs text-secondary">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <img src="/logo.svg" alt="" width={20} height={20} className="h-5 w-5 rounded" />
            <span>
              <strong className="font-semibold text-primary">Q-Gate</strong> — Post-Quantum Payment
              Gateway on QoreChain (powered by{" "}
              <code className="font-mono text-primary">QorePayGuard.sol</code>)
            </span>
          </div>
          <div className="flex items-center gap-5">
            <a
              href="https://github.com/rodigers/q-gate"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-secondary transition hover:text-primary"
            >
              GitHub ↗
            </a>
            <span className="font-mono text-muted">qorechain-diana · EVM 9800</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function App(): JSX.Element {
  return (
    <ThemeProvider>
      <QorePayProvider>
        <AppShell />
      </QorePayProvider>
    </ThemeProvider>
  );
}
