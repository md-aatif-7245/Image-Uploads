const CHANNEL_NAME = 'imagevault-images';
const LOCAL_EVENT = 'imagevault:images-updated';

let channel = null;

function getChannel() {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return null;
  if (!channel) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      channel = null;
    }
  }
  return channel;
}

export function notifyImagesUpdated(detail = {}) {
  window.dispatchEvent(new CustomEvent(LOCAL_EVENT, { detail }));
  const broadcast = getChannel();
  if (broadcast) {
    broadcast.postMessage({ type: 'images-updated', ...detail });
  }
}

export function onImagesUpdated(callback) {
  const handleLocal = (event) => callback(event.detail || {});

  window.addEventListener(LOCAL_EVENT, handleLocal);

  const broadcast = getChannel();
  const handleBroadcast = (event) => {
    if (event.data && event.data.type === 'images-updated') {
      callback(event.data);
    }
  };
  if (broadcast) {
    broadcast.addEventListener('message', handleBroadcast);
  }

  return () => {
    window.removeEventListener(LOCAL_EVENT, handleLocal);
    if (broadcast) {
      broadcast.removeEventListener('message', handleBroadcast);
    }
  };
}
