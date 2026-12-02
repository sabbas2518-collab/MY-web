// js/modules/shipping-api.js

export function getApiConfig() {
  try {
    const raw = localStorage.getItem('shipping_api_config');
    if (!raw) return {};
    return JSON.parse(raw);
  } catch { return {}; }
}

export function saveApiConfig(cfg) { 
  localStorage.setItem('shipping_api_config', JSON.stringify(cfg)); 
}

export async function getShipStationZone(fromZip, toZip) {
  try {
    // Call YOUR OWN Vercel backend, not ShipStation
    const response = await fetch('/api/zone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromZip, toZip })
    });

    if (!response.ok) {
      throw new Error('Failed to fetch zone from backend');
    }

    const data = await response.json();
    return data.zone;
  } catch (error) {
    console.error("Zone Fetch Error:", error);
    return 'N/A'; // Failsafe: If a zone fails, return N/A so the batch doesn't freeze
  }
}