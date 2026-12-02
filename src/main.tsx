import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Archivo is the typeface printed on the badge; the interface itself uses Nunito (tokens.css).
import "@fontsource/archivo-black/400.css";
import "@fontsource/archivo-narrow/400.css";
import "@fontsource/archivo-narrow/700.css";
import "./i18n/config";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/illustrator.css";
import "./styles/cloakroom.css";
import { applyTheme } from "./theme";
import App from "./App.tsx";

// Set the colours before the first paint so the window never flashes the wrong theme.
applyTheme();

// Development only: `?mock` runs the interface in a plain browser against a simulated desktop API.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has("mock")) {
  const { installMockElectronApi } = await import("./dev/mockElectronApi");
  installMockElectronApi();
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
