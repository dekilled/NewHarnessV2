import { useEffect, useState } from "react";
import { IN_ANDROID_APP, onNativeMessage, runNativeAction } from "@/lib/nativeApp";

// "Entrar com digital" lives in the Android app (BiometricLogin.kt); the page asks through the native channel.
export type BioStatus = { supported: boolean; enrolled: boolean };
export type BioLogin = { email: string; password: string };

/** Fingerprint status, kept current by the app's replies (null until it answers, or outside the app). */
export const useBiometric = () => {
  const [status, setStatus] = useState<BioStatus | null>(null);
  useEffect(() => {
    if (!IN_ANDROID_APP) return;
    const off = onNativeMessage((m) => {
      if (m.type === "bio") setStatus({ supported: m.supported, enrolled: m.enrolled });
    });
    runNativeAction("bio-query");
    return off;
  }, []);
  return status;
};

/** Shows the fingerprint prompt; resolves with the saved login, or null if the user chose the password. */
export const biometricLogin = () =>
  new Promise<BioLogin | null>((resolve, reject) => {
    const off = onNativeMessage((m) => {
      if (m.type === "bio-credentials") resolve({ email: m.email, password: m.password });
      else if (m.type === "bio-cancel") resolve(null);
      else if (m.type === "bio-error") reject(new Error(m.message));
      else return;
      off();
    });
    runNativeAction("bio-login");
  });

/** After a password login: the app asks whether to enable it (unless it is on, or was declined). */
export const offerBiometric = (login: BioLogin) => runNativeAction(`bio-offer:${JSON.stringify(login)}`);
/** From the account settings: straight to the fingerprint prompt. */
export const enrollBiometric = (login: BioLogin) => runNativeAction(`bio-enroll:${JSON.stringify(login)}`);
export const clearBiometric = () => runNativeAction("bio-clear");
