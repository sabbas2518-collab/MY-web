import { registerFeature } from '../../core/features.js';
registerFeature('created-date', {
  init() { console.log('[created-date] ready'); },
});