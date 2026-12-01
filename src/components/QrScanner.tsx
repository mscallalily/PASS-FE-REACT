import React, { useEffect, useRef, useState } from 'react';
import { Button } from './ui';

/** Reads one QR code locally. Gate actions still require staff confirmation. */
export default function QrScanner({ onScan, disabled = false }: { onScan: (code: string) => void; disabled?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const [active, setActive] = useState(false);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!active || disabled) return;
    let cancelled = false, consumed = false;
    let stream: MediaStream | undefined;
    let controls: { stop: () => void } | undefined;
    const stop = () => {
      controls?.stop();
      stream?.getTracks().forEach(track => track.stop());
    };
    setReady(false);
    setError('');
    void (async () => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera scanning needs HTTPS or localhost. You can still type the code or use a keyboard scanner.');
        }
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        if (cancelled) return;
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing } }, audio: false });
        if (cancelled) { stop(); return; }
        controls = await new BrowserQRCodeReader().decodeFromStream(stream, video.current!, (result, _error, scanControls) => {
          if (!result || cancelled || consumed) return;
          const code = result.getText().trim();
          if (!code) return;
          consumed = true;
          scanControls.stop();
          stop();
          setActive(false);
          onScanRef.current(code);
        });
        if (cancelled || consumed) stop();
        else setReady(true);
      } catch (cause) {
        stop();
        if (cancelled) return;
        const name = cause instanceof Error ? cause.name : '';
        setError(name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in your browser, then retry, or enter the code below.'
          : name === 'NotFoundError' ? 'No camera was found. Connect a camera or enter the code below.'
          : name === 'NotReadableError' ? 'The camera is in use. Close other camera apps and retry.'
          : cause instanceof Error ? cause.message : 'Unable to start the camera. Enter the code below.');
        setActive(false);
      }
    })();
    return () => { cancelled = true; stop(); };
  }, [active, disabled, facing]);

  return <div className="space-y-3">
    {active && !disabled && <>
      <video ref={video} muted playsInline className="w-full rounded-xl bg-slate-900 aspect-video object-cover" aria-label="QR scanner camera preview" />
      <p role="status" className="text-sm text-slate-600">{ready ? 'Point the camera at the visitor QR pass. One scan fills the pass code.' : 'Starting camera…'}</p>
    </>}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={disabled} onClick={() => setActive(value => !value)}>{active ? 'Stop camera' : 'Scan QR with camera'}</Button>
      {active && <Button variant="outline" disabled={disabled} onClick={() => setFacing(value => value === 'environment' ? 'user' : 'environment')}>Switch camera</Button>}
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </div>;
}
