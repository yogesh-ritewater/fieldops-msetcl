import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

/**
 * Camera barcode scanner for serial numbers.
 *
 * Uses the browser's built-in BarcodeDetector (Chrome on Android — what the
 * field engineers use), so no scanning library is added. Where it is not
 * available (e.g. iPhone Safari, desktop Firefox) the dialog says so and the
 * serial is typed instead. Reads common 1-D codes and QR codes.
 */

// Minimal typing — BarcodeDetector is not in TypeScript's DOM lib yet.
interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorLike { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => BarcodeDetectorLike;

const FORMATS = ['code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'codabar', 'qr_code', 'data_matrix'];

function isBarcodeScanSupported(): boolean {
  return typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
}

export function BarcodeScanDialog({
  open, title, onResult, onClose,
}: {
  open: boolean;
  title: string;
  onResult: (value: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    (async () => {
      if (!window.isSecureContext) {
        setError('The camera only works on a secure (https) page. Open the app over https, or type the serial number.');
        return;
      }
      if (!isBarcodeScanSupported()) {
        setError('Barcode scanning is not supported in this browser. Please type the serial number.');
        return;
      }
      setError(null);
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const Ctor = (window as unknown as { BarcodeDetector: BarcodeDetectorCtor }).BarcodeDetector;
        const detector = new Ctor({ formats: FORMATS });
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video);
            const value = codes.find((c) => c.rawValue?.trim())?.rawValue.trim();
            if (value) { onResult(value); return; }
          } catch { /* frame not ready — try the next one */ }
          timer = setTimeout(tick, 250);
        };
        void tick();
      } catch (err) {
        console.warn('[BarcodeScanDialog] camera unavailable:', err);
        setError('Could not open the camera. Allow camera access, or type the serial number.');
      }
    })();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  // onResult is a fresh callback each render; the scan session must not restart for it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  // Rendered in place (not portalled): it opens inside the checklist dialog,
  // and anything outside that dialog would have its clicks blocked.
  return (
    <div className="fixed inset-0 z-[10001] flex flex-col bg-black" role="dialog" aria-modal="true" aria-label="Scan barcode">
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <p className="text-sm font-medium">Scan serial no. — {title}</p>
        <button type="button" onClick={onClose} aria-label="Close scanner" className="rounded-full bg-white/10 p-1.5">
          <X className="h-5 w-5" />
        </button>
      </div>
      {error ? (
        <p className="m-4 rounded-lg bg-white p-4 text-sm text-gray-700">{error}</p>
      ) : (
        <div className="relative flex-1">
          <video ref={videoRef} className="h-full w-full object-cover" playsInline muted />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-32 -translate-y-1/2 rounded-lg border-2 border-white/80" />
          <p className="absolute inset-x-0 bottom-6 text-center text-xs text-white/80">
            Point the camera at the barcode on the item
          </p>
        </div>
      )}
    </div>
  );
}
