const TOKEN_KEY = 'imagevault_token';
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function apiUrl(path) {
  return `${API_BASE}${path}`;
}

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}

async function parseResponse(response) {
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const error = new Error(
      (data && data.error) || `Request failed with status ${response.status}`
    );
    error.status = response.status;
    throw error;
  }

  return data;
}

export async function unlock(password) {
  const response = await fetch(apiUrl('/api/auth/unlock'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return parseResponse(response);
}

export async function listImages({ page = 1, limit = 30 } = {}) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  const response = await fetch(`${apiUrl('/api/images')}?${params}`, {
    headers: { 'x-access-token': getToken() },
  });
  return parseResponse(response);
}

export function fileUrl(id) {
  return `${apiUrl(`/api/images/${id}/file`)}?token=${encodeURIComponent(getToken())}`;
}

export function downloadUrl(id) {
  return `${apiUrl(`/api/images/${id}/download`)}?token=${encodeURIComponent(getToken())}`;
}

export function downloadAllUrl() {
  return `${apiUrl('/api/images/download-all')}?token=${encodeURIComponent(getToken())}`;
}

export function downloadPageUrl(page, limit = 30) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    token: getToken(),
  });
  return `${apiUrl('/api/images/download-page')}?${params}`;
}

export async function deleteImage(id) {
  const response = await fetch(apiUrl(`/api/images/${id}`), {
    method: 'DELETE',
    headers: { 'x-access-token': getToken() },
  });
  return parseResponse(response);
}

export async function deleteImages(ids) {
  const response = await fetch(apiUrl('/api/images/delete'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-access-token': getToken(),
    },
    body: JSON.stringify({ ids }),
  });
  return parseResponse(response);
}

export function uploadImages({ files, onProgress }) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    files.forEach((file) => form.append('images', file, file.name));

    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl('/api/images'));

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        const error = new Error(
          (data && data.error) || `Upload failed with status ${xhr.status}`
        );
        error.status = xhr.status;
        reject(error);
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(form);
  });
}
