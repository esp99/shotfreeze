// Simple line icons drawn for the prototypes (24×24 viewBox, stroke only).
'use strict';
const ICONS = {
  select: '<path d="M5 3l14 8-6 1.5L10 19z"/>',
  rectangle: '<rect x="4" y="6" width="16" height="12" rx="1.5"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6"/>',
  arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
  line: '<path d="M5 19L19 5"/>',
  highlight: '<path d="M4 15h16v4H4z" fill="currentColor" opacity=".35"/><path d="M9 13l6-8 3 2-6 8z"/>',
  blur: '<circle cx="8" cy="8" r="2.5"/><circle cx="16" cy="8" r="2.5" opacity=".6"/><circle cx="8" cy="16" r="2.5" opacity=".6"/><circle cx="16" cy="16" r="2.5" opacity=".3"/>',
  pixelate: '<path d="M4 4h5v5H4zM15 4h5v5h-5zM9.5 9.5h5v5h-5zM4 15h5v5H4zM15 15h5v5h-5z"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  callout: '<path d="M4 5h16v10H11l-5 4v-4H4z"/>',
  step: '<circle cx="12" cy="12" r="8"/><path d="M11 9l2-1v8"/>',
  crop: '<path d="M7 3v14h14M3 7h14v14"/>',
  undo: '<path d="M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-2"/>',
  redo: '<path d="M15 7l5 5-5 5M20 12H9a5 5 0 000 10h2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
  export: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  star: '<path d="M12 4l2.4 5 5.6.6-4.2 3.8 1.2 5.6L12 16.3 7 19l1.2-5.6L4 9.6 9.6 9z"/>',
  chevron: '<path d="M7 10l5 5 5-5"/>',
};
const TOOLS = [
  ['select', 'Select', 'V'], ['rectangle', 'Rectangle', 'R'], ['ellipse', 'Ellipse', 'E'], ['arrow', 'Arrow', 'A'],
  ['line', 'Line', 'L'], ['text', 'Text', 'T'], ['callout', 'Callout', 'K'], ['step', 'Step', 'N'],
  ['highlight', 'Highlight', 'H'], ['blur', 'Blur', 'B'], ['pixelate', 'Pixelate', 'P'], ['crop', 'Crop', 'C'],
];
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
