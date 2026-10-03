import React from "react";
import ReactDOM from "react-dom/client";
import "@/fonts";
import "@/index.css";
import App from "@/App";
import { registerPwa } from "@/lib/pwa";

document.documentElement.classList.add("dark");
registerPwa();

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
