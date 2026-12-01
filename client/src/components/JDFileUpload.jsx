import { useRef } from 'react';
import { FileText, Upload, X, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

const MAX_JD_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_JD_EXTS = ['.pdf', '.doc', '.docx'];
const ALLOWED_JD_MIMES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Builds either a plain JSON object (when no JD file change is needed) or a
 * FormData payload containing all job fields + the attached JD file.
 */
export function buildJobPayload(formDataObj, jdFile, removeJd = false) {
  if (!jdFile && !removeJd) {
    return formDataObj;
  }

  const fd = new FormData();
  Object.entries(formDataObj).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      fd.append(key, JSON.stringify(value));
    } else {
      fd.append(key, String(value));
    }
  });

  if (jdFile) {
    fd.append('jdFile', jdFile);
  }
  if (removeJd) {
    fd.append('removeJd', 'true');
  }

  return fd;
}

export default function JDFileUpload({
  file,
  existingFilename,
  onSelectFile,
  onRemoveFile,
}) {
  const inputRef = useRef(null);

  const handleFileChange = (e) => {
    const selected = e.target.files?.[0];
    e.target.value = '';
    if (!selected) return;

    const ext = '.' + selected.name.split('.').pop().toLowerCase();
    const validExt = ALLOWED_JD_EXTS.includes(ext);
    const validMime = !selected.type || ALLOWED_JD_MIMES.includes(selected.type);

    if (!validExt || !validMime) {
      toast.error('Only PDF (.pdf) and Word (.doc, .docx) documents are accepted.');
      return;
    }

    if (selected.size === 0) {
      toast.error('The selected file is empty.');
      return;
    }

    if (selected.size > MAX_JD_SIZE) {
      toast.error('JD file size must be 5 MB or less.');
      return;
    }

    onSelectFile(selected);
  };

  const displayFilename = file?.name || existingFilename;

  return (
    <div>
      <label className="label">
        Job Description Document <span className="text-xs text-slate-400 font-normal">(optional · PDF, DOC, DOCX · max 5 MB)</span>
      </label>

      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={handleFileChange}
        className="hidden"
      />

      {displayFilename ? (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="h-4 w-4 text-brand-600 dark:text-brand-400 flex-shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">
                {displayFilename}
              </p>
              {file && (
                <p className="text-xs text-slate-400">{formatFileSize(file.size)}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="btn-secondary text-xs py-1 px-2.5"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Replace
            </button>
            <button
              type="button"
              onClick={onRemoveFile}
              className="btn-ghost p-1.5 text-red-500 hover:text-red-600 dark:text-red-400"
              aria-label="Remove JD attachment"
              title="Remove attachment"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="btn-secondary text-sm"
        >
          <Upload className="h-4 w-4" /> Attach JD File
        </button>
      )}
    </div>
  );
}
