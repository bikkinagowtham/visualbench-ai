import { Loader2, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';

interface DragDropUploadZoneProps {
  accept: string;
  allowedMimeTypes?: string[];
  allowedExtensions?: string[];
  maxFileSizeBytes?: number;
  multiple?: boolean;
  disabled?: boolean;
  loading?: boolean;
  label: string;
  helperText: string;
  compact?: boolean;
  onFilesSelected: (files: File[]) => void;
  onValidationError?: (message: string) => void;
}

export function DragDropUploadZone({
  accept,
  allowedMimeTypes = [],
  allowedExtensions = [],
  maxFileSizeBytes = 10 * 1024 * 1024,
  multiple = true,
  disabled = false,
  loading = false,
  label,
  helperText,
  compact = false,
  onFilesSelected,
  onValidationError,
}: DragDropUploadZoneProps) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const validateAndDispatch = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const valid: File[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const lowerName = file.name.toLowerCase();
      const extMatch =
        allowedExtensions.length === 0 || allowedExtensions.some((ext) => lowerName.endsWith(ext.toLowerCase()));
      const mimeMatch =
        allowedMimeTypes.length === 0 || (file.type ? allowedMimeTypes.includes(file.type) : extMatch);

      if (!mimeMatch && !extMatch) {
        errors.push(`"${file.name}" has an unsupported format (${file.type || 'unknown'}).`);
        continue;
      }
      if (file.size === 0) {
        errors.push(`"${file.name}" is empty (0 bytes).`);
        continue;
      }
      if (file.size > maxFileSizeBytes) {
        errors.push(
          `"${file.name}" exceeds the ${Math.round(maxFileSizeBytes / (1024 * 1024))}MB raw file limit.`,
        );
        continue;
      }
      valid.push(file);
    }

    if (errors.length > 0 && onValidationError) {
      onValidationError(errors.join(' '));
    }
    if (valid.length > 0) {
      onFilesSelected(multiple ? valid : [valid[0]]);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !loading) setDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (disabled || loading) return;
    validateAndDispatch(e.dataTransfer.files);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    validateAndDispatch(e.target.files);
    e.target.value = '';
  };

  return (
    <div
      role="button"
      tabIndex={disabled || loading ? -1 : 0}
      onClick={() => {
        if (!disabled && !loading) inputRef.current?.click();
      }}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !disabled && !loading) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`rounded-lg border border-dashed transition-colors cursor-pointer select-none ${
        compact ? 'px-4 py-3' : 'p-5'
      } ${
        dragging
          ? 'border-blue-400 bg-blue-950/30'
          : 'border-slate-700 bg-[#060913] hover:border-blue-500/70'
      } ${disabled || loading ? 'opacity-60 cursor-not-allowed' : ''}`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        onChange={handleInputChange}
        className="sr-only"
      />
      <div className="flex flex-col sm:flex-row items-center justify-center gap-3 text-center sm:text-left">
        <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-2 text-blue-400 shrink-0">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-white">{loading ? 'Processing files...' : label}</p>
          <p className="text-[11px] text-slate-400">{helperText}</p>
        </div>
      </div>
    </div>
  );
}
