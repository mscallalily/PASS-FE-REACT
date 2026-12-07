import { useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';

const LEVELS = [1, 1.5, 2, 3, 4];

/** A document image at its own proportions with zoom steps; scroll to move around a zoomed image. */
export default function ImageZoom({ src, alt }: { src: string; alt: string }) {
  const [level, setLevel] = useState(0);
  const zoom = LEVELS[level];
  const button = 'min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40';
  return <div className="space-y-3">
    <div className="flex items-center justify-end gap-2">
      <span className="mr-auto text-xs text-slate-500" aria-live="polite">{Math.round(zoom * 100)}%</span>
      <button type="button" className={button} onClick={() => setLevel(value => Math.max(0, value - 1))} disabled={level === 0} aria-label="Zoom out"><ZoomOut size={18} /></button>
      <button type="button" className={button} onClick={() => setLevel(value => Math.min(LEVELS.length - 1, value + 1))} disabled={level === LEVELS.length - 1} aria-label="Zoom in"><ZoomIn size={18} /></button>
      <button type="button" className={button} onClick={() => setLevel(0)} disabled={level === 0} aria-label="Reset zoom"><RotateCcw size={18} /></button>
    </div>
    <div className="max-h-[70vh] overflow-auto rounded-xl border border-slate-200 bg-slate-50">
      <img src={src} alt={alt} style={{ width: `${zoom * 100}%`, maxWidth: 'none' }} className="block h-auto" />
    </div>
  </div>;
}
