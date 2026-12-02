import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import jsQR from "jsqr";
import { CameraIcon } from "./Icons";

/** Prefix of every NoctuList organisation code, as shown in the admin QR. */
const JOIN_CODE_PREFIX = "noctulist-fb:";

type Props = {
  /** A connection action is running: the controls are disabled. */
  busy: boolean;
  /** Stores the code. Rejects with a readable message when the code is refused. */
  onSubmit: (code: string) => Promise<void>;
};

/** Enter the organisation code: scan the admin QR with the camera, or paste the code. */
export function JoinCodeForm({ busy, onSubmit }: Props) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<{ message: string; detail: string } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);

  const stopScan = useCallback(() => {
    if (frameRef.current != null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }, []);

  // Release the camera when the form leaves the screen.
  useEffect(() => stopScan, [stopScan]);

  const submit = useCallback(
    async (raw: string) => {
      setError(null);
      try {
        await onSubmit(raw.trim());
        setCode("");
      } catch (e) {
        setError({
          message: t("welcome.codeRefused"),
          detail: e instanceof Error ? e.message : ""
        });
      }
    },
    [onSubmit, t]
  );

  const startScan = useCallback(async () => {
    setError(null);
    setScanning(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("no video element");
      video.srcObject = stream;
      await video.play();

      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("no 2d context");

      const tick = () => {
        const current = videoRef.current;
        if (!streamRef.current || !current) return;
        if (current.readyState >= 2 && current.videoWidth > 0) {
          canvas.width = current.videoWidth;
          canvas.height = current.videoHeight;
          context.drawImage(current, 0, 0, canvas.width, canvas.height);
          const image = context.getImageData(0, 0, canvas.width, canvas.height);
          const found = jsQR(image.data, image.width, image.height, {
            inversionAttempts: "dontInvert"
          });
          // Other QR codes in view are ignored: keep scanning until a NoctuList code shows up.
          if (found?.data?.trim().startsWith(JOIN_CODE_PREFIX)) {
            stopScan();
            // The scanned code is never shown: it carries the organisation's sign-in secrets.
            void submit(found.data);
            return;
          }
        }
        frameRef.current = requestAnimationFrame(tick);
      };
      frameRef.current = requestAnimationFrame(tick);
    } catch {
      stopScan();
      setError({ message: t("welcome.cameraUnavailable"), detail: "" });
    }
  }, [stopScan, submit, t]);

  return (
    <div className="join-form">
      {scanning ? (
        <div className="join-scan">
          <video ref={videoRef} className="join-scan-video" muted playsInline />
          <p className="hint">{t("welcome.scanHint")}</p>
          <button type="button" onClick={stopScan}>
            {t("welcome.stopScan")}
          </button>
        </div>
      ) : (
        <button type="button" className="tonal join-scan-start" disabled={busy} onClick={() => void startScan()}>
          <CameraIcon size={18} />
          {t("welcome.scanQr")}
        </button>
      )}

      <div className="join-separator" role="separator">
        <span>{t("welcome.or")}</span>
      </div>

      <form
        className="join-paste"
        onSubmit={(event) => {
          event.preventDefault();
          if (code.trim()) void submit(code);
        }}
      >
        <label className="field-label" htmlFor="join-code">
          {t("welcome.codeLabel")}
        </label>
        <textarea
          id="join-code"
          className="join-code-input"
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setError(null);
          }}
          rows={3}
          placeholder={t("welcome.codePlaceholder")}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
        />
        <button type="submit" className="primary" disabled={busy || !code.trim()}>
          {t("welcome.continue")}
        </button>
      </form>

      {error ? (
        <p className="notice-error" role="alert">
          {error.message}
          {error.detail ? <small className="notice-detail">{error.detail}</small> : null}
        </p>
      ) : null}
    </div>
  );
}
