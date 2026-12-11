import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearToken,
  deleteImage,
  deleteImages,
  downloadAllUrl,
  downloadPageUrl,
  downloadUrl,
  fileUrl,
  getToken,
  listImages,
  setToken,
  unlock,
} from '../api.js';
import { onImagesUpdated } from '../events.js';
import { formatDate, formatSize } from '../format.js';

const PAGE_SIZE = 30;

function getPageItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  if (currentPage <= 4) {
    return [1, 2, 3, 4, 'ellipsis', totalPages];
  }

  if (currentPage >= totalPages - 3) {
    return [
      1,
      'ellipsis',
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }

  return [1, 'ellipsis', currentPage - 1, currentPage, currentPage + 1, 'ellipsis', totalPages];
}

export default function Gallery() {
  const [token, setTokenState] = useState(() => getToken());
  const [password, setPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [images, setImages] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [paginationReady, setPaginationReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const requestIdRef = useRef(0);
  const knownTotalRef = useRef(0);
  const hasLoadedRef = useRef(false);

  const resetGalleryState = useCallback(() => {
    requestIdRef.current += 1;
    knownTotalRef.current = 0;
    hasLoadedRef.current = false;
    setPage(1);
    setTotal(0);
    setTotalPages(1);
    setPaginationReady(false);
    setImages([]);
    setSelected(new Set());
    setLoading(false);
    setDeleting(false);
  }, []);

  const handleRequestError = useCallback((requestError) => {
    if (requestError.status === 401) {
      clearToken();
      setTokenState('');
      resetGalleryState();
      setError('Your session expired. Enter the password again.');
    } else {
      setError(requestError.message);
    }
  }, [resetGalleryState]);

  const load = useCallback(
    async ({ silent = false, announce = false, announceNew = false } = {}) => {
      const requestId = ++requestIdRef.current;

      if (!silent) {
        setLoading(true);
        setError('');
      }

      try {
        const data = await listImages({ page, limit: PAGE_SIZE });
        if (requestId !== requestIdRef.current) return;

        const next = data.images || [];
        const totalCount = Number.isFinite(data.total) ? data.total : next.length;
        const sharedPages = Number.isFinite(data.totalPages) ? data.totalPages : 1;
        const returnedPage = Number.isFinite(data.page) ? data.page : page;
        const hasPagination =
          Number.isFinite(data.total) &&
          Number.isFinite(data.totalPages) &&
          Number.isFinite(data.page);
        const previousTotal = knownTotalRef.current;
        const isFirstLoad = !hasLoadedRef.current;
        knownTotalRef.current = totalCount;
        hasLoadedRef.current = true;
        const newCount = isFirstLoad ? 0 : Math.max(0, totalCount - previousTotal);

        setImages(next);
        setTotal(totalCount);
        setTotalPages(Math.max(1, sharedPages));
        setPaginationReady(hasPagination);
        if (returnedPage !== page) {
          setPage(returnedPage);
        }

        const ids = new Set(next.map((image) => image.id));
        setSelected((previous) => {
          const kept = [...previous].filter((id) => ids.has(id));
          return kept.length === previous.size ? previous : new Set(kept);
        });

        if (announce) {
          setNotice(
            newCount > 0
              ? `${newCount} new image${newCount === 1 ? '' : 's'} uploaded.`
              : 'Gallery refreshed.'
          );
        } else if (announceNew && newCount > 0) {
          setNotice(`${newCount} new image${newCount === 1 ? '' : 's'} uploaded.`);
        }
      } catch (loadError) {
        if (requestId !== requestIdRef.current) return;
        if (!silent || loadError.status === 401) {
          handleRequestError(loadError);
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [handleRequestError, page]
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
      resetGalleryState();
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
    resetGalleryState();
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
  const pageDownloadDisabled = !paginationReady || loading || deleting || images.length === 0;

  function toggleSelectAll() {
    setSelected(allSelected ? new Set() : new Set(images.map((image) => image.id)));
  }

  function goToPage(nextPage) {
    if (loading || deleting) return;
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    if (clamped === page) return;

    setSelected(new Set());
    setPage(clamped);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
      await load({ silent: true });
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
      await load({ silent: true });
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
            {total} image{total === 1 ? '' : 's'} uploaded from anywhere.
          </p>
        </div>
        <div className="head-actions">
          {paginationReady && (
            <a
              className={`btn${pageDownloadDisabled ? ' disabled' : ''}`}
              href={pageDownloadDisabled ? undefined : downloadPageUrl(page, PAGE_SIZE)}
              aria-disabled={pageDownloadDisabled}
              onClick={(event) => {
                if (pageDownloadDisabled) event.preventDefault();
              }}
            >
              Download page {page} (.zip)
            </a>
          )}
          <a
            className={`btn btn-primary${total === 0 ? ' disabled' : ''}`}
            href={total > 0 ? downloadAllUrl() : undefined}
            aria-disabled={total === 0}
            onClick={(event) => {
              if (total === 0) event.preventDefault();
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
        <>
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

          {totalPages > 1 && (
            <nav className="pagination" aria-label="Gallery pages">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => goToPage(page - 1)}
                disabled={loading || deleting || page <= 1}
              >
                Previous
              </button>

              {getPageItems(page, totalPages).map((item, index) => {
                if (item === 'ellipsis') {
                  return (
                    <span
                      className="pagination-ellipsis"
                      key={`ellipsis-${index}`}
                      aria-hidden="true"
                    >
                      &hellip;
                    </span>
                  );
                }

                return (
                  <button
                    type="button"
                    className={`btn btn-ghost page-number${item === page ? ' active' : ''}`}
                    key={item}
                    onClick={() => goToPage(item)}
                    disabled={loading || deleting}
                    aria-current={item === page ? 'page' : undefined}
                    aria-label={`Go to page ${item}`}
                  >
                    {item}
                  </button>
                );
              })}

              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => goToPage(page + 1)}
                disabled={loading || deleting || page >= totalPages}
              >
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
