import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      // Never force-reload first-time visitors; only reload returning sessions upgrading SW
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => reg.update().catch(() => undefined))
      .catch(() => undefined);
    navigator.storage?.persist?.().catch(() => undefined);
  });
}

mount(App, {
  target: document.getElementById("app")!,
});
