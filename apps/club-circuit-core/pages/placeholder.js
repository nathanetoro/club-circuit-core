import { h } from '../ui.js';

export function comingNext(title) {
  return h('div', { class: 'card' },
    h('h2', {}, title),
    h('p', { class: 'mute' }, 'This page is coming in the next step.'));
}
