const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'defs',
  'marker',
  'lineargradient',
  'radialgradient',
  'stop',
  'title',
  'desc',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'xmlns',
  'viewbox',
  'width',
  'height',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'dx',
  'dy',
  'd',
  'points',
  'transform',
  'font-size',
  'font-weight',
  'font-family',
  'text-anchor',
  'dominant-baseline',
  'id',
  'offset',
  'stop-color',
  'stop-opacity',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'orient',
  'markerunits',
  'marker-end',
  'marker-start',
  'marker-mid',
  'gradientunits',
  'gradienttransform',
  'preserveaspectratio',
]);

const FALLBACK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 220" width="100%" height="100%"><rect x="24" y="50" width="312" height="120" rx="14" fill="rgba(15,23,42,0.8)" stroke="#38bdf8" stroke-width="1.5"/><text x="180" y="114" fill="#e2e8f0" font-size="14" font-family="Segoe UI, sans-serif" text-anchor="middle">Diagrama indisponível</text></svg>';

function sanitizeAttrValue(attrName: string, value: string): string | null {
  const trimmed = value.trim();
  const lower = trimmed.toLowerCase();

  if (lower.includes('javascript:') || lower.includes('data:text/html') || lower.includes('expression(')) {
    return null;
  }

  if (lower.includes('url(')) {
    // Permite apenas referencias locais url(#id)
    const match = /^url\(\s*#([a-zA-Z0-9_-]+)\s*\)$/i.exec(trimmed);
    if (!match) {
      return null;
    }
    return `url(#${match[1]})`;
  }

  if (attrName === 'href' || attrName === 'xlink:href') {
    return null;
  }

  return trimmed;
}

function cleanNode(node: Element, doc: Document): Element | null {
  const tag = node.tagName.toLowerCase();
  if (!ALLOWED_SVG_TAGS.has(tag)) {
    return null;
  }

  const cleaned = doc.createElementNS('http://www.w3.org/2000/svg', node.tagName);

  for (const attr of Array.from(node.attributes)) {
    const attrName = attr.name.toLowerCase();
    if (attrName.startsWith('on') || !ALLOWED_SVG_ATTRS.has(attrName)) {
      continue;
    }
    const safeVal = sanitizeAttrValue(attrName, attr.value);
    if (safeVal !== null) {
      cleaned.setAttribute(attr.name, safeVal);
    }
  }

  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      cleaned.appendChild(doc.createTextNode(child.textContent ?? ''));
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const cleanChild = cleanNode(child as Element, doc);
      if (cleanChild) {
        cleaned.appendChild(cleanChild);
      }
    }
  }

  return cleaned;
}

export function sanitizeSvg(rawSvg: string): string {
  const input = (rawSvg ?? '').trim();
  const match = /<svg[\s\S]*<\/svg>/i.exec(input);
  const candidate = match ? match[0] : input;
  if (!candidate.toLowerCase().startsWith('<svg')) {
    return FALLBACK_SVG;
  }

  const parser = new DOMParser();
  const parsed = parser.parseFromString(candidate, 'image/svg+xml');
  const parserError = parsed.querySelector('parsererror');
  const root = parsed.documentElement;

  if (parserError || !root || root.tagName.toLowerCase() !== 'svg') {
    return FALLBACK_SVG;
  }

  const outDoc = document.implementation.createDocument('http://www.w3.org/2000/svg', 'svg', null);
  const cleanedRoot = cleanNode(root, outDoc);
  if (!cleanedRoot) {
    return FALLBACK_SVG;
  }

  if (!cleanedRoot.getAttribute('viewBox')) {
    cleanedRoot.setAttribute('viewBox', '0 0 360 220');
  }
  cleanedRoot.setAttribute('width', '100%');
  cleanedRoot.setAttribute('height', '100%');

  return new XMLSerializer().serializeToString(cleanedRoot);
}

export function createSanitizedSvgElement(rawSvg: string): SVGSVGElement | null {
  const safeMarkup = sanitizeSvg(rawSvg);
  const parsed = new DOMParser().parseFromString(safeMarkup, 'image/svg+xml');
  const root = parsed.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg') {
    return null;
  }
  return document.importNode(root, true) as unknown as SVGSVGElement;
}
