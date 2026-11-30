/**
 * The device's position: through the desktop app's bridge (an IP lookup, see the privacy page), else the browser's
 * geolocation. Rejects when neither gives one.
 */
export function locateDevice(): Promise<{ lat: number; lon: number }> {
  const electronAPI = (
    window as unknown as {
      electronAPI?: { getLocation: () => Promise<{ latitude: number; longitude: number }> };
    }
  ).electronAPI;
  if (electronAPI) {
    return electronAPI.getLocation().then((c) => ({ lat: c.latitude, lon: c.longitude }));
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('No geolocation'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      reject,
    );
  });
}
