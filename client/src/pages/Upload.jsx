import { useEffect, useRef, useState } from 'react';
import { uploadImages } from '../api.js';
import { notifyImagesUpdated } from '../events.js';
import { formatSize } from '../format.js';

const fileKey = (file) => `${file.name}:${file.size}:${file.lastModified}`;

export default function Upload() {
  const [files, setFiles] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const inputRef = useRef(null);
  const filesRef = useRef(files);
  filesRef.current = files;

  useEffect(() => {
    return () => {
      filesRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
    };
  }, []);

  const totalSize = files.reduce((sum, item) => sum + item.file.size, 0);

  function addFiles(list) {
    const incoming = Array.from(list || []).filter((file) => file.type.startsWith('image/'));
    if (incoming.length === 0) {
      setError('Only image files can be uploaded.');
      return;
    }

    setError('');
    setSuccess('');
    setFiles((previous) => {
      const seen = new Set(previous.map((item) => fileKey(item.file)));
      const next = [...previous];
      for (const file of incoming) {
        const key = fileKey(file);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({
          id: `${key}:${Math.random().toString(36).slice(2)}`,
          file,
          preview: URL.createObjectURL(file),
        });
      }
      return next;
    });
  }

  function removeFile(id) {
    setFiles((previous) => {
      const target = previous.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.preview);
      return previous.filter((item) => item.id !== id);
    });
  }

  function resetFiles() {
    setFiles((previous) => {
      previous.forEach((item) => URL.revokeObjectURL(item.preview));
      return [];
    });
    if (inputRef.current) inputRef.current.value = '';
  }

  function clearAll() {
    resetFiles();
    setError('');
    setSuccess('');
  }

  async function handleUpload() {
    setError('');
    setSuccess('');

    if (files.length === 0) {
      setError('Select at least one image first.');
      return;
    }

    setUploading(true);
    setProgress(0);

    try {
      const result = await uploadImages({
        files: files.map((item) => item.file),
        onProgress: setProgress,
      });
      resetFiles();
      const count = result.uploaded;
      setSuccess(
        `Uploaded ${count} image${count === 1 ? '' : 's'}. The gallery will refresh automatically.`
      );
      notifyImagesUpdated({ count });
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploading(false);
    }
  }

  const uploadLabel = uploading
    ? `Uploading… ${progress}%`
    : files.length > 0
      ? `Upload ${files.length} image${files.length === 1 ? '' : 's'}`
      : 'Upload images';

  return (
    <section className="page">
      <div className="page-head">
        <h1>Upload images</h1>
        <p>Choose one or many images from anywhere and send them to the vault.</p>
      </div>

      <div className="card">
        <input
          ref={inputRef}
          className="file-input"
          type="file"
          accept="image/*"
          multiple
          disabled={uploading}
          onChange={(event) => {
            addFiles(event.target.files);
            event.target.value = '';
          }}
        />

        <div
          className={`dropzone${dragging ? ' dragging' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            addFiles(event.dataTransfer.files);
          }}
        >
          <div className="dropzone-icon" aria-hidden="true">
            +
          </div>
          <p className="dropzone-title">Click to choose images or drag &amp; drop</p>
          <p className="dropzone-sub">PNG, JPG, GIF, WebP &middot; multiple files allowed</p>
        </div>

        {files.length > 0 && (
          <div className="selection">
            <div className="selection-head">
              <span>
                {files.length} selected &middot; {formatSize(totalSize)}
              </span>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={clearAll}
                disabled={uploading}
              >
                Clear all
              </button>
            </div>
            <ul className="preview-grid">
              {files.map((item) => (
                <li className="preview" key={item.id}>
                  <img src={item.preview} alt={item.file.name} />
                  <button
                    type="button"
                    className="preview-remove"
                    onClick={() => removeFile(item.id)}
                    disabled={uploading}
                    aria-label={`Remove ${item.file.name}`}
                  >
                    &times;
                  </button>
                  <span className="preview-name" title={item.file.name}>
                    {item.file.name}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {uploading && (
          <div
            className="progress"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="progress-bar" style={{ width: `${progress}%` }} />
            <span className="progress-label">{progress}%</span>
          </div>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {success && (
          <div className="alert alert-success" role="status">
            {success}
          </div>
        )}

        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleUpload}
            disabled={uploading || files.length === 0}
          >
            {uploadLabel}
          </button>
        </div>
      </div>
    </section>
  );
}
