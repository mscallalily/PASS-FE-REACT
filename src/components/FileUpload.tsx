import React, { useEffect, useRef, useState } from 'react';
import { Upload, FileText, X, Camera, RefreshCw, Maximize2 } from 'lucide-react';
import { Modal } from './ui';
import ImageZoom from './ImageZoom';

export const MAX_FILE_MB = 5;
const ACCEPT = 'image/png,image/jpeg,application/pdf';
export const IMAGE_ACCEPT = 'image/png,image/jpeg';

export function validateFile(f: File, accept = ACCEPT): string | null {
  if (!accept.split(',').includes(f.type)) return accept.includes('application/pdf') ? 'Upload a JPG, PNG or PDF file' : 'Upload a JPG or PNG photo';
  if (!Number.isFinite(f.size) || f.size <= 0) return 'This file is empty or unreadable. Choose it again.';
  if (f.size > MAX_FILE_MB * 1024 * 1024) return `File must be ${MAX_FILE_MB} MB or smaller`;
  return null;
}

/**
 * Shared document upload field (school ID, driver's license, OR/CR). Validates type and size before upload.
 * `capture` adds a camera "Retake Photo" option (where the device supports it) next to "Reupload";
 * `preview` shows the chosen image before submission; with `viewer` it is a compact thumbnail that opens
 * the full image in a zoomable dialog (the form and the selected file stay as they are).
 */
export default function FileUpload({ label, file, error, onChange, onError, accept = ACCEPT, capture = false, preview = false, viewer = false, disabled = false, prepare, required = false }: {
  label: string;
  file: File | null;
  error?: string;
  onChange: (f: File | null) => void;
  onError: (msg: string) => void;
  accept?: string;
  capture?: boolean;
  preview?: boolean;
  viewer?: boolean;
  disabled?: boolean;
  /** Optional step before validation, e.g. fitting an oversized phone photo. */
  prepare?: (f: File) => Promise<File>;
  required?: boolean;
}) {
  const id = React.useId();
  const [localError, setLocalError] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const picked = useRef(0);
  const [preparing, setPreparing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);
  useEffect(() => {
    if (!preview || !file || !file.type.startsWith('image/')) { setPreviewUrl(null); return; }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, preview]);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    const seq = ++picked.current;
    let chosen = f;
    if (prepare && accept.split(',').includes(f.type)) {
      setPreparing(true);
      chosen = await prepare(f).catch(() => f);
      if (seq !== picked.current) return; // A newer photo was chosen meanwhile.
      setPreparing(false);
    }
    const problem = validateFile(chosen, accept);
    setLocalError(problem ?? '');
    if (problem) onError(problem);
    else onChange(chosen);
  };
  disabled = disabled || preparing;
  const imageAccept = accept.split(',').filter(type => type.startsWith('image/')).join(',') || IMAGE_ACCEPT;
  const problem = error || localError;
  return (
    <div className="pass-file-upload" role="group" aria-label={label} aria-describedby={problem ? id + '-error' : id + '-help'}>
      <label htmlFor={id} className="text-sm font-medium text-slate-700 block mb-1.5">{label}{required && <span className="ml-1 text-red-600" aria-hidden="true">*</span>}</label>
      <input id={id} aria-label={'Upload ' + label} aria-invalid={problem ? true : undefined} aria-describedby={problem ? id + '-error' : id + '-help'} required={required && !file} ref={ref} type="file" accept={accept} className="hidden" disabled={disabled} onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      {capture && <input ref={cameraRef} type="file" accept={imageAccept} capture="environment" className="hidden" disabled={disabled} onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />}
      {file ? (
        <div className="space-y-2">
          <div className="flex items-center gap-3 border border-green-200 bg-green-50 rounded-xl px-4 py-3">
            <FileText size={18} className="text-green-600 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-700 truncate">{file.name}</p>
              <p className="text-xs text-green-700">{(file.size / 1024).toFixed(0)} KB · Ready to submit</p>
            </div>
            <button type="button" disabled={disabled} onClick={() => { setLocalError(''); onChange(null); }} className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50" aria-label="Remove file"><X size={16} /></button>
          </div>
          {previewUrl && !viewer && <img src={previewUrl} alt={`Preview of ${label}`} className="max-h-64 w-full rounded-xl border border-slate-200 object-contain bg-slate-50" />}
          {previewUrl && viewer && <>
            <button type="button" onClick={() => setViewing(true)} aria-label={`View ${label} at full size`}
              className="group relative block h-28 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">
              <img src={previewUrl} alt={`Preview of ${label}`} className="h-full w-full object-contain" />
              <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-white/90 px-2 py-1 text-xs font-medium text-slate-700 shadow-sm"><Maximize2 size={12} aria-hidden="true" />View</span>
            </button>
            <Modal open={viewing} onClose={() => setViewing(false)} title={label} size="xl"><ImageZoom src={previewUrl} alt={label} /></Modal>
          </>}
          {capture && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={disabled} onClick={() => cameraRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:border-[#2563EB] disabled:opacity-50"><Camera size={15} />Retake Photo</button>
              <button type="button" disabled={disabled} onClick={() => ref.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:border-[#2563EB] disabled:opacity-50"><RefreshCw size={15} />Reupload</button>
            </div>
          )}
        </div>
      ) : capture ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" disabled={disabled} onClick={() => cameraRef.current?.click()}
            className={`flex flex-col items-center gap-1.5 border-2 border-dashed ${problem ? 'border-red-400' : 'border-slate-300'} rounded-xl px-4 py-5 text-slate-500 hover:border-[#2563EB] hover:text-[#2563EB] transition-colors disabled:opacity-50`}>
            <Camera size={20} /><span className="text-sm font-medium">Take Photo</span><span className="text-xs text-slate-400">Uses the camera where supported</span>
          </button>
          <button type="button" disabled={disabled} onClick={() => ref.current?.click()}
            className={`flex flex-col items-center gap-1.5 border-2 border-dashed ${problem ? 'border-red-400' : 'border-slate-300'} rounded-xl px-4 py-5 text-slate-500 hover:border-[#2563EB] hover:text-[#2563EB] transition-colors disabled:opacity-50`}>
            <Upload size={20} /><span className="text-sm font-medium">Upload Image</span><span className="text-xs text-slate-400">JPG or PNG · up to {MAX_FILE_MB} MB</span>
          </button>
        </div>
      ) : (
        <button type="button" disabled={disabled} onClick={() => ref.current?.click()}
          className={`w-full flex flex-col items-center gap-1.5 border-2 border-dashed ${problem ? 'border-red-400' : 'border-slate-300'} rounded-xl px-4 py-6 text-slate-500 hover:border-[#2563EB] hover:text-[#2563EB] transition-colors`}>
          <Upload size={20} />
          <span className="text-sm font-medium">Tap to upload</span>
          <span className="text-xs text-slate-400">{accept.includes('application/pdf') ? 'JPG, PNG or PDF' : 'JPG or PNG'} · up to {MAX_FILE_MB} MB</span>
        </button>
      )}
      {preparing && <p className="text-xs text-slate-500 mt-1" role="status">Preparing photo…</p>}
      <p id={id + '-help'} className="text-xs text-slate-500 mt-2">{file ? 'Selected on this device. Submit the form to upload it.' : 'Choose a clear, readable file.'}{required ? ' Required.' : ''}</p>
      {problem && <p id={id + '-error'} role="alert" className="text-xs text-red-600 mt-1">{problem}</p>}
    </div>
  );
}
