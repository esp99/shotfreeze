// Shared by the TASK-28 prototypes: a fake capture with three annotations (rectangle,
// arrow, text box), selection, and a small style model. Each prototype page supplies its
// own toolbar and property controls and calls `Proto.start(renderControls)`.
// Static mock-up only: nothing here is wired to the app.
'use strict';

const Proto = (() => {
  const PALETTE = ['#e5484d', '#f76b15', '#ffc53d', '#30a46c', '#0090ff', '#8e4ec6', '#1c2024', '#ffffff'];

  /** The style model the prototypes assume (see the comparison in the README). */
  const objects = {
    rectangle: { kind: 'rectangle', label: 'Rectangle', outline: '#e5484d', width: 4, fill: '#e5484d', fillOn: false, fillOpacity: 0.25 },
    arrow: { kind: 'arrow', label: 'Arrow', outline: '#e5484d', width: 6, heads: 'end' },
    text: { kind: 'text', label: 'Text box', outline: '#1c2024', width: 0, fill: '#ffc53d', fillOn: true, fillOpacity: 1, textColor: '#1c2024', fontSize: 20 },
  };

  /** Quick styles. Each applies to the kinds that have the properties it sets. */
  const PRESETS = [
    { name: 'Red outline', style: { outline: '#e5484d', width: 4, fillOn: false, heads: 'end' } },
    { name: 'Red, soft fill', style: { outline: '#e5484d', width: 4, fill: '#e5484d', fillOn: true, fillOpacity: 0.2 } },
    { name: 'Marker', style: { outline: '#ffc53d', width: 0, fill: '#ffc53d', fillOn: true, fillOpacity: 0.45 } },
    { name: 'Blue bold', style: { outline: '#0090ff', width: 8, fillOn: false, heads: 'end' } },
    { name: 'Dark label', style: { outline: '#1c2024', width: 0, fill: '#1c2024', fillOn: true, fillOpacity: 1, textColor: '#ffffff' } },
    { name: 'Sticky note', style: { outline: '#1c2024', width: 1, fill: '#ffc53d', fillOn: true, fillOpacity: 1, textColor: '#1c2024' } },
    { name: 'Green, thin', style: { outline: '#30a46c', width: 2, fillOn: false, heads: 'both' } },
    { name: 'White on photo', style: { outline: '#ffffff', width: 6, fillOn: false, textColor: '#ffffff', fill: '#1c2024', fillOpacity: 0.6 } },
  ];

  let selected = 'rectangle';
  let renderControls = () => {};

  const SVG = 'http://www.w3.org/2000/svg';
  const make = (name, attrs, parent) => {
    const node = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (parent) parent.append(node);
    return node;
  };

  /** Applies only the properties the object has (a preset's arrow heads don't touch a rectangle). */
  function applyStyle(change) {
    const target = objects[selected];
    for (const [key, value] of Object.entries(change)) {
      if (key in target) target[key] = value;
    }
    if (target.kind === 'arrow') target.width = Math.max(1, target.width);
    draw();
    renderControls(target);
  }

  function select(kind) {
    selected = kind;
    draw();
    renderControls(objects[kind]);
  }

  /** A fake app window as the "capture". */
  function drawBackdrop(svg) {
    make('rect', { x: 0, y: 0, width: 720, height: 440, fill: '#f3f4f6' }, svg);
    make('rect', { x: 0, y: 0, width: 720, height: 36, fill: '#dfe3e8' }, svg);
    for (let i = 0; i < 3; i++) make('circle', { cx: 18 + i * 18, cy: 18, r: 6, fill: ['#ff5f57', '#febc2e', '#28c840'][i] }, svg);
    make('rect', { x: 0, y: 36, width: 170, height: 404, fill: '#e9ecef' }, svg);
    for (let i = 0; i < 7; i++) make('rect', { x: 18, y: 60 + i * 34, width: 110 - (i % 3) * 18, height: 10, rx: 5, fill: '#c3c9d0' }, svg);
    make('rect', { x: 200, y: 64, width: 300, height: 18, rx: 4, fill: '#1c2024', opacity: 0.8 }, svg);
    for (let i = 0; i < 5; i++) make('rect', { x: 200, y: 104 + i * 22, width: 470 - (i % 2) * 90, height: 9, rx: 4, fill: '#b6bdc6' }, svg);
    make('rect', { x: 200, y: 232, width: 140, height: 34, rx: 6, fill: '#0090ff' }, svg);
    make('rect', { x: 222, y: 245, width: 96, height: 8, rx: 4, fill: '#fff' }, svg);
    make('rect', { x: 360, y: 232, width: 110, height: 34, rx: 6, fill: '#fff', stroke: '#c3c9d0' }, svg);
    for (let i = 0; i < 4; i++) make('rect', { x: 200, y: 300 + i * 22, width: 380 - (i % 3) * 60, height: 9, rx: 4, fill: '#c9cfd6' }, svg);
  }

  function hex(color, opacity) {
    const value = Math.round(opacity * 255).toString(16).padStart(2, '0');
    return color + value;
  }

  function drawRectangle(svg, o) {
    const g = make('g', { 'data-kind': 'rectangle', class: 'object' }, svg);
    make('rect', { x: 186, y: 220, width: 300, height: 58, rx: 3, fill: o.fillOn ? hex(o.fill, o.fillOpacity) : 'transparent', stroke: o.width > 0 ? o.outline : 'none', 'stroke-width': o.width }, g);
    return { x: 186, y: 220, width: 300, height: 58 };
  }

  function drawArrow(svg, o) {
    const g = make('g', { 'data-kind': 'arrow', class: 'object' }, svg);
    const start = { x: 600, y: 360 }, end = { x: 486, y: 270 };
    const head = (from, to) => {
      const angle = Math.atan2(to.y - from.y, to.x - from.x), size = 10 + o.width * 2;
      const p = (a) => `${to.x - size * Math.cos(angle + a)},${to.y - size * Math.sin(angle + a)}`;
      make('polygon', { points: `${to.x},${to.y} ${p(0.45)} ${p(-0.45)}`, fill: o.outline }, g);
    };
    make('line', { x1: start.x, y1: start.y, x2: end.x, y2: end.y, stroke: 'transparent', 'stroke-width': 18 }, g); // easier to click
    make('line', { x1: start.x, y1: start.y, x2: end.x, y2: end.y, stroke: o.outline, 'stroke-width': o.width, 'stroke-linecap': 'round' }, g);
    if (o.heads === 'end' || o.heads === 'both') head(start, end);
    if (o.heads === 'both') head(end, start);
    return { x: end.x, y: end.y, width: start.x - end.x, height: start.y - end.y, line: true };
  }

  function drawText(svg, o) {
    const g = make('g', { 'data-kind': 'text', class: 'object' }, svg);
    const width = 230, height = o.fontSize * 2.4;
    make('rect', { x: 470, y: 370, width, height, rx: 6, fill: o.fillOn ? hex(o.fill, o.fillOpacity) : 'transparent', stroke: o.width > 0 ? o.outline : 'none', 'stroke-width': o.width }, g);
    const text = make('text', { x: 484, y: 370 + height / 2 + o.fontSize * 0.35, fill: o.textColor, 'font-size': o.fontSize, 'font-family': 'Segoe UI, sans-serif', 'font-weight': 600 }, g);
    text.textContent = 'Click Save first';
    return { x: 470, y: 370, width, height };
  }

  function draw() {
    const svg = document.querySelector('#scene');
    svg.replaceChildren();
    drawBackdrop(svg);
    const boxes = {
      rectangle: drawRectangle(svg, objects.rectangle),
      arrow: drawArrow(svg, objects.arrow),
      text: drawText(svg, objects.text),
    };
    const box = boxes[selected];
    const pad = 6;
    if (box.line) {
      for (const [x, y] of [[486, 270], [600, 360]]) make('rect', { x: x - 5, y: y - 5, width: 10, height: 10, class: 'handle' }, svg);
    } else {
      make('rect', { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2, class: 'selection' }, svg);
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]]) {
        make('rect', { x: box.x - pad + x * (box.width + pad * 2) - 5, y: box.y - pad + y * (box.height + pad * 2) - 5, width: 10, height: 10, class: 'handle' }, svg);
      }
    }
    for (const g of svg.querySelectorAll('.object')) g.addEventListener('click', () => select(g.dataset.kind));
    document.dispatchEvent(new CustomEvent('scene-drawn', { detail: { box, kind: selected } }));
  }

  /** A small preview of a preset, drawn for the selected object's kind. */
  function presetPreview(preset, kind) {
    const s = { ...objects[kind], ...preset.style };
    const svg = make('svg', { viewBox: '0 0 64 40', width: 64, height: 40, class: 'preset-preview' });
    make('rect', { x: 0, y: 0, width: 64, height: 40, fill: '#eef0f3' }, svg);
    if (kind === 'arrow') {
      make('line', { x1: 10, y1: 32, x2: 52, y2: 10, stroke: s.outline, 'stroke-width': Math.max(1.5, s.width / 2), 'stroke-linecap': 'round' }, svg);
      make('polygon', { points: '54,8 42,10 50,18', fill: s.outline }, svg);
      if (s.heads === 'both') make('polygon', { points: '8,34 20,32 12,24', fill: s.outline }, svg);
    } else if (kind === 'text') {
      make('rect', { x: 6, y: 9, width: 52, height: 22, rx: 4, fill: s.fillOn ? hex(s.fill, s.fillOpacity) : 'transparent', stroke: s.width > 0 ? s.outline : 'none', 'stroke-width': Math.min(2, s.width) }, svg);
      const t = make('text', { x: 32, y: 24, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 600, fill: s.textColor, 'font-family': 'Segoe UI, sans-serif' }, svg);
      t.textContent = 'Aa';
    } else {
      make('rect', { x: 8, y: 8, width: 48, height: 24, rx: 2, fill: s.fillOn ? hex(s.fill, s.fillOpacity) : 'transparent', stroke: s.width > 0 ? s.outline : 'none', 'stroke-width': Math.max(1, Math.min(4, s.width / 2)) }, svg);
    }
    return svg;
  }

  /** Colour swatches plus a custom colour. `allowNone` adds a "no colour" choice. */
  function swatches(current, onPick, { allowNone = false } = {}) {
    const row = document.createElement('div');
    row.className = 'swatches';
    if (allowNone) {
      const none = document.createElement('button');
      none.className = 'swatch none' + (current === null ? ' current' : '');
      none.title = 'None';
      none.addEventListener('click', () => onPick(null));
      row.append(none);
    }
    for (const color of PALETTE) {
      const button = document.createElement('button');
      button.className = 'swatch' + (color === current ? ' current' : '');
      button.style.background = color;
      button.title = color;
      button.addEventListener('click', () => onPick(color));
      row.append(button);
    }
    const custom = document.createElement('input');
    custom.type = 'color';
    custom.title = 'Other colour';
    custom.value = current ?? '#000000';
    custom.addEventListener('input', () => onPick(custom.value));
    row.append(custom);
    return row;
  }

  function start(render) {
    renderControls = render;
    draw();
    renderControls(objects[selected]);
  }

  return { PALETTE, PRESETS, objects, start, select, applyStyle, presetPreview, swatches, selected: () => selected };
})();
