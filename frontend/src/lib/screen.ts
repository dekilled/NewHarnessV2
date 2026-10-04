import { IN_ANDROID_APP, onNativeMessage, runNativeAction } from "@/lib/nativeApp";
import { uploadAttachment } from "@/lib/api";

// "Ver a tela" in the assistant panel (👁): what the phone shows under the panel, handed over by the
// Android assistant session (text + screenshot) only if the user allowed it for the assistant.
export type Screen = { text: string; url: string; imageId: string | null };

const asked = (): Promise<{ available: boolean; text: string; url: string; image: string }> =>
  new Promise((resolve) => {
    const none = { available: false, text: "", url: "", image: "" };
    if (!IN_ANDROID_APP) return resolve(none);
    const timer = setTimeout(() => (off(), resolve(none)), 2500);
    const off = onNativeMessage((m) => {
      if (m.type !== "screen") return;
      clearTimeout(timer);
      off();
      resolve(m);
    });
    runNativeAction("screen-get");
  });

const jpegFile = (base64: string) => {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], "tela.jpg", { type: "image/jpeg" });
};

/** Asks the app for the screen (twice: the system delivers it a moment after the panel opens) and uploads the screenshot. */
export const captureScreen = async (): Promise<Screen | null> => {
  let got = await asked();
  if (!got.available || (!got.text && !got.image)) {
    await new Promise((r) => setTimeout(r, 1200));
    got = await asked();
  }
  if (!got.available || (!got.text && !got.image)) return null;
  let imageId: string | null = null;
  if (got.image) {
    try {
      imageId = (await uploadAttachment(jpegFile(got.image))).id;
    } catch {
      /* the text alone still helps */
    }
  }
  return { text: got.text, url: got.url, imageId };
};
