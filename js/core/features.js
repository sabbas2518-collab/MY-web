const features = new Map();
export function registerFeature(name, api) { if (features.has(name)) console.warn(`Feature "${name}" already registered — replacing.`); features.set(name, api); console.log(`[features] registered: ${name}`); }
export function getFeature(name) { return features.get(name); }
export function listFeatures() { return Array.from(features.keys()); }
export function runHook(hookName, payload, ctx = {}) {
  const results = [];
  features.forEach((api, name) => {
    if (api.hooks && typeof api.hooks[hookName] === 'function') {
      try { const r = api.hooks[hookName](payload, ctx); if (r !== undefined) results.push({ name, result: r }); } catch (e) { console.error(`[feature:${name}] hook ${hookName} failed:`, e); }
    }
  });
  return results;
}