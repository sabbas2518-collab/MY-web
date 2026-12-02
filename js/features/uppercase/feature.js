import { registerFeature } from '../../core/features.js';
import { state } from '../../core/state.js';

registerFeature('uppercase', {
  init() {
    const cb = document.getElementById('optUppercase');
    if (cb) state.fill.options.uppercase = cb.checked;
  },
  hooks: {
    transformValue(payload) {
      if (!state.fill.options.uppercase) return undefined;
      return String(payload.value).toUpperCase();
    },
  },
});