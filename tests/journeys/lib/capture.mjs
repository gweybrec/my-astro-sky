/* global document, getComputedStyle, Node, FileReader -- used inside the page */
// Captures the page as a mockup board (`--capture` of play.mjs): the app's DOM in the state reached, written as a
// Claude Design `.dc.html` board that links the app's own stylesheet (`desk/app.css`), so a proposal is later made of
// the app's real pieces. Sky-map canvases become pictures of their box; photos become pictures; scrolled boxes are
// scrolled again by the board's script. Pictures are files named by their content (`pictures/<hash>.<ext>`), uploaded
// to the canvas's asset store before publishing. Nothing is sent anywhere here.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The board's file name for a state id: `sky.dso.edit` → `DeskSkyDsoEdit.dc.html`. */
export function boardFileName(id, prefix = 'Desk') {
  const name = id
    .split(/[.~@-]/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('');
  return `${prefix}${name}.dc.html`;
}

/** Text escaped for the board: `{{` would be read as a hole of the board's template. */
const esc = (s) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\{\{/g, '{&#8203;{');
const escAttr = (s) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/\{\{/g, '{&#8203;{');

/**
 * Runs in the page: the body's markup with the elements a board cannot hold marked by placeholders, and what the
 * frame must carry (theme, body styles).
 */
function readPage() {
  const VOID = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'source',
    'track',
    'wbr',
  ]);
  const SKIP = new Set([
    'SCRIPT',
    'STYLE',
    'LINK',
    'NOSCRIPT',
    'TEMPLATE',
    'META',
    'TITLE',
    'IFRAME',
  ]);
  const SVG = 'http://www.w3.org/2000/svg';
  const canvases = [];
  const images = [];
  const out = [];
  // Text and attributes travel as parts and are escaped in Node.
  const attrs = (el, extra = {}) => {
    const list = [];
    for (const a of el.attributes) {
      if (a.name.startsWith('on')) continue;
      if (a.name in extra) continue;
      list.push([a.name, a.value]);
    }
    for (const [k, v] of Object.entries(extra)) if (v !== null) list.push([k, v]);
    return list;
  };
  const open = (tag, list) => out.push({ open: tag, attrs: list });
  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out.push({ text: node.nodeValue });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node;
    if (SKIP.has(el.tagName)) return;
    const isSvg = el.namespaceURI === SVG;
    // Hidden HTML elements are left out (an SVG's defs and symbols are kept: they draw through references).
    if (!isSvg && getComputedStyle(el).display === 'none') return;
    const tag = isSvg ? el.tagName : el.tagName.toLowerCase();
    if (tag === 'canvas') {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      const style = `${el.getAttribute('style') ?? ''};width:${r.width}px;height:${r.height}px;display:block`;
      canvases.push({ x: r.left, y: r.top, w: r.width, h: r.height });
      // Found again for its picture, taken alone (`pictureOfCanvas`); the mark is not written in the board.
      el.setAttribute('data-board-cap', String(canvases.length - 1));
      open('img', [
        ...attrs(el, { style: null, width: null, height: null, 'data-board-cap': null }),
        ['style', style],
        ['alt', ''],
        ['src', `@@CANVAS${canvases.length - 1}@@`],
      ]);
      return;
    }
    const extra = {};
    if (tag === 'img') {
      const src = el.currentSrc || el.getAttribute('src') || '';
      if (src) {
        images.push(src);
        extra.src = `@@IMAGE${images.length - 1}@@`;
        extra.srcset = null;
        // Found again for its bytes (`readPicture`); the mark is not written in the board.
        el.setAttribute('data-board-img', String(images.length - 1));
        extra['data-board-img'] = null;
      }
    }
    if (tag === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'checkbox' || type === 'radio') {
        extra.checked = el.checked ? '' : null;
      } else if (type !== 'file' && type !== 'password') {
        extra.value = el.value;
      }
    }
    if (tag === 'option') extra.selected = el.selected ? '' : null;
    // A box scrolled in the app is scrolled again by the board's script.
    if (!isSvg && (el.scrollTop > 0 || el.scrollLeft > 0))
      extra['data-board-scroll'] = `${Math.round(el.scrollTop)},${Math.round(el.scrollLeft)}`;
    open(tag, attrs(el, extra));
    if (tag === 'textarea') {
      out.push({ text: el.value });
    } else if (!VOID.has(tag)) {
      for (const child of el.childNodes) walk(child);
    }
    if (!VOID.has(tag)) out.push({ close: tag });
  };
  for (const child of document.body.childNodes) walk(child);
  const body = getComputedStyle(document.body);
  return {
    parts: out,
    canvases,
    images,
    theme: document.documentElement.getAttribute('data-theme') ?? '',
    htmlClass: document.documentElement.getAttribute('class') ?? '',
    bodyClass: document.body.getAttribute('class') ?? '',
    bodyStyle: {
      'font-family': body.fontFamily,
      'font-size': body.fontSize,
      'line-height': body.lineHeight,
      color: body.color,
      background: body.backgroundColor,
    },
    lang: document.documentElement.lang || 'fr',
  };
}

/** Runs in the page: a picture's bytes, base64, and its type. */
async function readPicture([index, src]) {
  // A picture already shown is copied from its element (a `blob:` address cannot be fetched again here): a photo
  // as JPEG, a small picture (an icon) as PNG.
  const img = document.querySelector(`[data-board-img="${index}"]`);
  if (img && img.complete && img.naturalWidth > 0) {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d').drawImage(img, 0, 0);
    const large = img.naturalWidth * img.naturalHeight > 160_000;
    const type = large ? 'image/jpeg' : 'image/png';
    return { data: canvas.toDataURL(type, 0.85).split(',')[1], type };
  }
  const res = await fetch(src);
  const blob = await res.blob();
  const data = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(blob);
  });
  return { data, type: blob.type };
}

const EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/gif': 'gif',
};

/**
 * A canvas's own drawing, without what the page shows over it (a dialog's backdrop, the dialog, tooltips): everything
 * else is hidden for the picture. Transparent parts stay transparent (PNG); a canvas drawn edge to edge is a JPEG.
 * Returns [bytes, extension].
 */
async function pictureOfCanvas(page, index, box) {
  await page.evaluate((i) => {
    const style = document.createElement('style');
    style.id = 'board-cap-style';
    style.textContent = `html,body{background:transparent!important}*{visibility:hidden!important;transition:none!important}[data-board-cap="${i}"]{visibility:visible!important}`;
    document.head.appendChild(style);
  }, index);
  try {
    const png = await page.screenshot({
      type: 'png',
      omitBackground: true,
      clip: { x: box.x, y: box.y, width: box.w, height: box.h },
    });
    const { default: sharp } = await import('sharp');
    const stats = await sharp(png).stats();
    return stats.isOpaque
      ? [await sharp(png).jpeg({ quality: 82 }).toBuffer(), 'jpg']
      : [png, 'png'];
  } finally {
    await page.evaluate(() => document.getElementById('board-cap-style')?.remove());
  }
}

/** Saves picture bytes under `pictures/`, named by their content; returns the name. */
function savePicture(dir, bytes, ext) {
  const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 20);
  const name = `${hash}.${ext}`;
  const file = path.join(dir, 'pictures', name);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  return name;
}

/**
 * Captures the page into `<dir>/project/<file>` (pictures in `<dir>/project/pictures/`) and records the board in
 * `<dir>/boards.json`. `size` is the window's size, the board's frame.
 */
export async function captureBoard(
  page,
  { dir, id, title, pageId, size, file = boardFileName(id) },
) {
  const project = path.join(dir, 'project');
  const read = await page.evaluate(readPage);
  const pictures = [];
  const canvasNames = [];
  for (const [i, c] of read.canvases.entries())
    canvasNames.push(savePicture(project, ...(await pictureOfCanvas(page, i, c))));
  const imageNames = [];
  const unread = [];
  for (const [i, src] of read.images.entries()) {
    try {
      const { data, type } = await page.evaluate(readPicture, [i, src]);
      imageNames.push(savePicture(project, Buffer.from(data, 'base64'), EXT[type] ?? 'png'));
    } catch (err) {
      unread.push(`${src.slice(0, 80)}: ${String(err.message ?? err).split('\n')[0]}`);
      imageNames.push(null);
    }
  }
  // The marks that found the canvases and pictures again leave the app's page.
  await page.evaluate(() =>
    document.querySelectorAll('[data-board-cap],[data-board-img]').forEach((el) => {
      el.removeAttribute('data-board-cap');
      el.removeAttribute('data-board-img');
    }),
  );
  const fill = (v) =>
    v
      .replace(/@@CANVAS(\d+)@@/g, (_, i) => `pictures/${canvasNames[i]}`)
      .replace(/@@IMAGE(\d+)@@/g, (_, i) => (imageNames[i] ? `pictures/${imageNames[i]}` : ''));
  const html = [];
  for (const p of read.parts) {
    if (p.text !== undefined) html.push(esc(p.text));
    else if (p.close) html.push(`</${p.close}>`);
    else html.push(`<${p.open}${p.attrs.map(([k, v]) => ` ${k}="${escAttr(fill(v))}"`).join('')}>`);
  }
  for (const n of [...canvasNames, ...imageNames]) if (n && !pictures.includes(n)) pictures.push(n);

  const frameStyle = [
    'position:relative',
    'overflow:hidden',
    'transform:translateZ(0)',
    `width:${size.width}px`,
    `height:${size.height}px`,
    ...Object.entries(read.bodyStyle).map(([k, v]) => `${k}:${v}`),
  ].join(';');
  const frameAttrs = [
    ['id', 'board-root'],
    ['class', `${read.htmlClass} ${read.bodyClass}`.trim()],
    ['data-theme', read.theme],
    ['style', frameStyle],
  ]
    .filter(([, v]) => v !== '')
    .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
    .join('');
  const board = `<!doctype html>
<html lang="${escAttr(read.lang)}">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="desk/app.css">
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;0,600;1,300;1,400&amp;family=DM+Mono:ital,wght@0,400;0,500;1,400&amp;family=Outfit:wght@300;400;500;600&amp;display=swap" rel="stylesheet">
<style>
body{margin:0}
</style>
</helmet>
<div${frameAttrs}>${html.join('')}</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${size.width},"height":${size.height}}}'>
class Component extends DCLogic {
componentDidMount() {
document.querySelectorAll('[data-board-scroll]').forEach(function (el) {
var at = el.getAttribute('data-board-scroll').split(',');
el.scrollTop = Number(at[0]);
el.scrollLeft = Number(at[1]);
});
}
renderVals() {
return {};
}
}
</script>
</body>
</html>
`;
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, file), board);
  const listFile = path.join(dir, 'boards.json');
  const list = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8')) : [];
  const entry = {
    id,
    title,
    page: pageId,
    file,
    pictures,
    bytes: Buffer.byteLength(board),
    ...(unread.length ? { unread } : {}),
  };
  const at = list.findIndex((b) => b.id === id);
  if (at === -1) list.push(entry);
  else list[at] = entry;
  fs.writeFileSync(listFile, JSON.stringify(list, null, 2));
  return entry;
}
