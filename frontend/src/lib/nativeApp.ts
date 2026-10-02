// Bridge to the Android app (android/). The app tags its WebView user agent and, after every load
// of this page, hands the top frame a MessagePort (see MainActivity.connectNativeChannel); menu
// actions are sent through it. Messages from iframes (e.g. the app in the preview) are ignored.
export const IN_ANDROID_APP = /\bHarnessAndroid\//.test(navigator.userAgent);

export type NativeAction = "login" | "logs" | "restart" | "reload" | "password-changed" | "reset-password" | `bg:#${string}`;

const HELLO = "harness-app-port";
let port: MessagePort | null = null;
const pending: NativeAction[] = [];

if (IN_ANDROID_APP) {
  window.addEventListener("message", (e) => {
    // Native messages have no source window; only this window itself is also trusted.
    if (e.data !== HELLO || !e.ports[0] || (e.source !== null && e.source !== window)) return;
    port = e.ports[0];
    pending.splice(0).forEach((a) => port!.postMessage(a));
  });
}

export const runNativeAction = (action: NativeAction) => {
  if (port) port.postMessage(action);
  else if (action.startsWith("bg:")) pending.splice(0, pending.length, ...pending.filter((a) => !a.startsWith("bg:")), action);
  else pending.push(action);
};
