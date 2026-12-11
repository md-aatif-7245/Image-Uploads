import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearToken,
  deleteImage,
  deleteImages,
  downloadAllUrl,
  downloadUrl,
  fileUrl,
  getToken,
  listImages,
  setToken,
  unlock,
} from '../api.js';
import { onImagesUpdated } from '../events.js';
import { formatDate, formatSize } from '../format.js';

export default function Gallery() {
  const [token, setTokenState] = useState(() => getToken());
  const [password, setPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const knownIdsRef = useRef(new Set());
  const loadingRef = useRef(false);

  const handleRequestError = useCallback((requestError) => {
    if (requestError.status === 401) {
      clearToken();
      setTokenState('');
      setImages([]);
      setSelected(new Set());
      knownIdsRef.current = new Set();
      setError('Your session expired. Enter the password again.');
    } else {
      setError(requestError.message);
    }
  }, []);

  const load = useCallback(
    async ({ silent = false, announce = false, announceNew = false } = {}) => {
      if (loadingRef.current) return;
      loadingRef.current = true;

      if (!silent) {
        setLoading(true);
        setError('');
      }

      try {
        const data = await listImages();
        const next = data.images || [];
        const knownIds = knownIdsRef.current;
        const added =
          knownIds.size > 0 ? next.filter((image) => !knownIds.has(image.id)) : [];
        knownIdsRef.current = new Set(next.map((image) => image.id));

        setImages(next);
        const ids = new Set(next.map((image) => image.id));
        setSelected((previous) => {
          const kept = [...previous].filter((id) => ids.has(id));
          return kept.length === previous.size ? previous : new Set(kept);
        });

        if (announce) {
          setNotice(
            added.length > 0
              ? `${added.length} new image${added.length === 1 ? '' : 's'} uploaded.`
              : 'Gallery refreshed.'
          );
        } else if (announceNew && added.length > 0) {
          setNotice(`${added.length} new image${added.length === 1 ? '' : 's'} uploaded.`);
        }
      } catch (loadError) {
        if (!silent || loadError.status === 401) {
          handleRequestError(loadError);
        }
      } finally {
        loadingRef.current = false;
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [handleRequestError]
  );

  useEffect(() => {
    if (token) load();
  }, [token, load]);

  useEffect(() => {
    if (!token) return undefined;
    return onImagesUpdated(() => {
      load({ announce: true });
    });
  }, [token, load]);

  useEffect(() => {
    if (!token) return undefined;

    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') {
        load({ silent: true, announceNew: true });
      }
    };

    const interval = window.setInterval(refreshIfVisible, 15000);
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [token, load]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function handleUnlock(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setUnlocking(true);
    try {
      const data = await unlock(password);
      knownIdsRef.current = new Set();
      setToken(data.token);
      setTokenState(data.token);
      setPassword('');
    } catch (unlockError) {
      setError(unlockError.message);
    } finally {
      setUnlocking(false);
    }
  }

  function handleLock() {
    clearToken();
    setTokenState('');
    setImages([]);
    setSelected(new Set());
    knownIdsRef.current = new Set();
    setError('');
    setNotice('');
  }

  function toggleSelect(id) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const selectedIds = images.filter((image) => selected.has(image.id)).map((image) => image.id);
  const selectedCount = selectedIds.length;
  const allSelected = images.length > 0 && images.every((image) => selected.has(image.id));

  function toggleSelectAll() {
    setSelected(allSelected ? new Set() : new Set(images.map((image) => image.id)));
  }

  async function handleDeleteOne(image) {
    if (deleting) return;
    const confirmed = window.confirm(`Delete "${image.filename}"? This cannot be undone.`);
    if (!confirmed) return;

    setError('');
    setNotice('');
    setDeleting(true);
    try {
      await deleteImage(image.id);
      setImages((previous) => previous.filter((item) => item.id !== image.id));
      setSelected((previous) => {
        const next = new Set(previous);
        next.delete(image.id);
        return next;
      });
      setNotice(`Deleted "${image.filename}".`);
    } catch (deleteError) {
      handleRequestError(deleteError);
    } finally {
      setDeleting(false);
    }
  }

  async function handleDeleteSelected() {
    if (deleting || selectedCount === 0) return;
    const confirmed = window.confirm(
      `Delete ${selectedCount} selected image${selectedCount === 1 ? '' : 's'}? This cannot be undone.`
    );
    if (!confirmed) return;

    setError('');
    setNotice('');
    setDeleting(true);
    try {
      const result = await deleteImages(selectedIds);
      const deleted = new Set(result.deletedIds || []);
      setImages((previous) => previous.filter((image) => !deleted.has(image.id)));
      setSelected(new Set());

      const failed = (result.failedIds || []).length;
      if (failed > 0) {
        setError(
          `Deleted ${result.deleted} image${result.deleted === 1 ? '' : 's'}, but ${failed} could not be deleted.`
        );
      } else {
        setNotice(
          `Deleted ${result.deleted} image${result.deleted === 1 ? '' : 's'}.`
        );
      }
    } catch (deleteError) {
      handleRequestError(deleteError);
    } finally {
      setDeleting(false);
    }
  }

  if (!token) {
    return (
      <section className="page narrow">
        <div className="card lock-card">
          <div className="lock-icon" aria-hidden="true">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="4" y="10" width="16" height="10" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
          </div>
          <h1>Protected gallery</h1>
          <p>Enter the shared password to view, download, and delete uploaded images.</p>

          <form className="lock-form" onSubmit={handleUnlock}>
            <label className="field">
              <span className="field-label">Password</span>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter gallery password"
                autoComplete="current-password"
                autoFocus
              />
            </label>

            {error && <div className="alert alert-error">{error}</div>}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={unlocking || !password}
            >
              {unlocking ? 'Checking…' : 'Unlock gallery'}
            </button>
          </form>
        </div>
      </section>
    );
  }

  return (
    <section className="page">
      <div className="page-head row">
        <div>
          <h1>Gallery</h1>
          <p>
            {images.length} image{images.length === 1 ? '' : 's'} uploaded from anywhere.
          </p>
        </div>
        <div className="head-actions">
          <a
            className={`btn btn-primary${images.length === 0 ? ' disabled' : ''}`}
            href={images.length > 0 ? downloadAllUrl() : undefined}
            aria-disabled={images.length === 0}
            onClick={(event) => {
              if (images.length === 0) event.preventDefault();
            }}
          >
            Download all (.zip)
          </a>
          <button type="button" className="btn btn-ghost" onClick={handleLock}>
            Lock
          </button>
        </div>
      </div>

      <div className="toolbar">
        <div className="toolbar-group">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => load()}
            disabled={loading || deleting}
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          {images.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={toggleSelectAll}
              disabled={deleting}
            >
              {allSelected ? 'Clear selection' : 'Select all'}
            </button>
          )}
        </div>

        {selectedCount > 0 && (
          <div className="toolbar-group">
            <span className="selection-count">
              {selectedCount} selected
            </span>
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleDeleteSelected}
              disabled={deleting}
            >
              {deleting ? 'Deleting…' : `Delete selected (${selectedCount})`}
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      )}

      {loading && images.length === 0 ? (
        <div className="empty">Loading images…</div>
      ) : images.length === 0 ? (
        <div className="empty">
          No images here yet. Upload some from the Upload page and they will appear in this
          gallery.
        </div>
      ) : (
        <ul className="gallery-grid">
          {images.map((image) => {
            const isSelected = selected.has(image.id);
            return (
              <li
                className={`gallery-card${isSelected ? ' selected' : ''}`}
                key={image.id}
              >
                <label className="select-box" title="Select image">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(image.id)}
                    disabled={deleting}
                    aria-label={`Select ${image.filename}`}
                  />
                </label>
                <a
                  className="thumb"
                  href={fileUrl(image.id)}
                  target="_blank"
                  rel="noreferrer"
                  title="Open full size"
                >
                  <img src={fileUrl(image.id)} alt={image.filename} loading="lazy" />
                </a>
                <div className="gallery-meta">
                  <p className="gallery-name" title={image.filename}>
                    {image.filename}
                  </p>
                  <p className="gallery-sub">
                    {formatSize(image.size)} &middot; {formatDate(image.uploadedAt)}
                  </p>
                  <div className="card-actions">
                    <a className="btn btn-small" href={downloadUrl(image.id)}>
                      Download
                    </a>
                    <button
                      type="button"
                      className="btn btn-small btn-danger"
                      onClick={() => handleDeleteOne(image)}
                      disabled={deleting}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
