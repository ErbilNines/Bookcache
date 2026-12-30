import JSZip from 'jszip';

const EPUB_MIMETYPE = 'application/epub+zip';
const XML_NS = 'http://www.w3.org/1999/xhtml';
const EPUB_NS = 'http://www.idpf.org/2007/ops';
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const XML_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const DROP_ELEMENTS = new Set(['applet', 'button', 'embed', 'form', 'iframe', 'object', 'script', 'style', 'textarea']);

const text = (value) => String(value ?? '');
const escapeXml = (value) => text(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/[&<>"']/g, (c) => XML_ESCAPE[c]);
const tagsFor = (work) => (Array.isArray(work?.tags) ? work.tags : [])
  .map((tag) => text(typeof tag === 'string' ? tag : (tag?.t || tag?.name)).trim())
  .filter(Boolean);

export function filterLibraryWorks(works, {
  query = '', status = 'all', follow = 'all', tags = [], sort = 'title',
} = {}) {
  const q = text(query).trim().toLowerCase();
  const requiredTags = tags.map((tag) => text(tag).trim().toLowerCase()).filter(Boolean);
  const filtered = (works || []).filter((work) => {
    if (status === 'complete' && work.status !== 'complete') return false;
    if (status === 'ongoing' && work.status === 'complete') return false;
    if (follow === 'following' && !work.follow) return false;
    if (follow === 'not-following' && work.follow) return false;
    const workTags = new Set(tagsFor(work).map((tag) => tag.toLowerCase()));
    if (requiredTags.some((tag) => !workTags.has(tag))) return false;
    if (!q) return true;
    return [work.title, work.customTitle, work.author, work.source, work.url, work.sourceUrl, work.fandom, ...workTags]
      .some((value) => text(value).toLowerCase().includes(q));
  });

  if (sort === 'author') filtered.sort((a, b) => text(a.author).localeCompare(text(b.author)));
  else if (sort === 'source') filtered.sort((a, b) => text(a.source).localeCompare(text(b.source)) || text(a.title).localeCompare(text(b.title)));
  else if (sort === 'added') filtered.sort((a, b) => text(b.createdAt || b.addedAt).localeCompare(text(a.createdAt || a.addedAt)));
  else if (sort === 'status') filtered.sort((a, b) => text(a.status).localeCompare(text(b.status)) || text(a.title).localeCompare(text(b.title)));
  else filtered.sort((a, b) => text(a.title).localeCompare(text(b.title)));
  return filtered;
}

export function formatLinksText(works, { includeMetadata = false } = {}) {
  const links = [];
  const seen = new Set();
  for (const work of works || []) {
    const raw = text(work.url || work.sourceUrl || work.externalUrl).trim();
    if (!raw) continue;
    let url;
    let key;
    try {
      const parsed = new URL(raw);
      if (!['http:', 'https:'].includes(parsed.protocol)) continue;
      parsed.hash = '';
      if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(/\/+$/, '');
      url = parsed.href;
      key = url;
    } catch { continue; }
    if (seen.has(key)) continue;
    seen.add(key);
    if (includeMetadata) {
      const title = text(work.title || 'Untitled').replace(/[\r\n]+/g, ' ').trim();
      const author = text(work.author).replace(/[\r\n]+/g, ' ').trim();
      links.push(`# ${title}${author ? ` — ${author}` : ''}`);
    }
    links.push(url);
  }
  return links.length ? `${includeMetadata ? '# Bookcache library links\n' : ''}${links.join('\n')}\n` : '';
}

export function selectLibraryWorks(works, selectedIds, scope = 'selected') {
  if (scope === 'filtered') return [...(works || [])];
  const ids = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || []);
  return (works || []).filter((work) => ids.has(work.id));
}

export function epubEligibility(work, chapters) {
  const cached = (chapters || []).filter((chapter) => text(chapter.content).trim());
  if (!cached.length) return { eligible: false, reason: 'Metadata only — no cached chapter text.' };
  if (cached.length !== chapters.length) {
    return { eligible: false, reason: 'Some chapters do not have cached text; full EPUB export is unavailable.' };
  }
  return { eligible: true, reason: '' };
}

function isSafeHref(value) {
  const href = text(value).trim();
  if (!href || href.startsWith('#') || href.startsWith('/') || href.startsWith('./') || href.startsWith('../')) return true;
  return /^(https?:|mailto:)/i.test(href);
}

function serializeNode(node) {
  if (node.nodeType === 3) return escapeXml(node.nodeValue);
  if (node.nodeType !== 1) return '';
  const name = text(node.localName || node.nodeName).toLowerCase();
  if (!/^[a-z][a-z0-9-]*$/.test(name) || DROP_ELEMENTS.has(name)) return '';
  const attrs = [];
  for (const attr of Array.from(node.attributes || [])) {
    const attrName = text(attr.name).toLowerCase();
    const value = text(attr.value);
    if (!/^[a-z_:][a-z0-9_.:-]*$/.test(attrName) || attrName.startsWith('on')
      || ['srcdoc', 'style', 'srcset', 'poster', 'background'].includes(attrName)) continue;
    if (attrName === 'xmlns' && ![XML_NS, SVG_NS].includes(value)) continue;
    if (attrName === 'xmlns:xlink' && value !== XLINK_NS) continue;
    if (attrName === 'xmlns:epub' && value !== EPUB_NS) continue;
    if (attrName.includes(':') && !['xml:lang', 'xml:space', 'xlink:href', 'epub:type', 'xmlns:xlink', 'xmlns:epub'].includes(attrName)) continue;
    if (['href', 'xlink:href'].includes(attrName) && !isSafeHref(value)) continue;
    if (attrName === 'src' && /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) continue;
    attrs.push(`${attrName}="${escapeXml(value)}"`);
  }
  const start = `<${name}${attrs.length ? ` ${attrs.join(' ')}` : ''}`;
  if (VOID_ELEMENTS.has(name)) return `${start}/>`;
  return `${start}>${Array.from(node.childNodes || []).map(serializeNode).join('')}</${name}>`;
}

export function sanitizeHtmlToXhtml(html) {
  if (typeof DOMParser === 'undefined') throw new Error('HTML parser unavailable');
  const doc = new DOMParser().parseFromString(`<html><body>${text(html)}</body></html>`, 'text/html');
  if (!doc.body) throw new Error('Could not parse chapter HTML');
  return Array.from(doc.body.childNodes || []).map(serializeNode).join('');
}

export async function createEpubBlob(work, chapters) {
  const eligibility = epubEligibility(work, chapters);
  if (!eligibility.eligible) throw new Error(eligibility.reason);
  const zip = new JSZip();
  const sorted = [...chapters].sort((a, b) => (a.n || 0) - (b.n || 0));
  const title = text(work.title || 'Untitled');
  const identifier = text(work.id || work.url || title);
  const chapterNames = sorted.map((chapter, i) => `chapter-${String(i + 1).padStart(4, '0')}.xhtml`);

  zip.file('mimetype', EPUB_MIMETYPE, { compression: 'STORE' });
  zip.file('META-INF/container.xml',
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
    '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip.file('OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">` +
    `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">` +
    `<dc:identifier id="book-id">${escapeXml(identifier)}</dc:identifier>` +
    `<dc:title>${escapeXml(title)}</dc:title>` +
    `<dc:creator>${escapeXml(work.author || 'Unknown')}</dc:creator>` +
    `<dc:language>${escapeXml(work.language || 'und')}</dc:language>` +
    `<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}</meta>` +
    `</metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>` +
    `${chapterNames.map((name, i) => `<item id="chapter-${i + 1}" href="${name}" media-type="application/xhtml+xml"/>`).join('')}` +
    `</manifest><spine>${chapterNames.map((_, i) => `<itemref idref="chapter-${i + 1}"/>`).join('')}</spine></package>`);
  zip.file('OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?><html xmlns="${XML_NS}" xmlns:epub="${EPUB_NS}"><head><title>Contents</title></head>` +
    `<body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>` +
    `${sorted.map((chapter, i) => `<li><a href="${chapterNames[i]}">${escapeXml(chapter.title || `Chapter ${chapter.n || i + 1}`)}</a></li>`).join('')}` +
    `</ol></nav></body></html>`);

  sorted.forEach((chapter, i) => {
    const chapterTitle = text(chapter.title || `Chapter ${chapter.n || i + 1}`);
    zip.file(`OEBPS/${chapterNames[i]}`,
      `<?xml version="1.0" encoding="UTF-8"?><html xmlns="${XML_NS}" xmlns:epub="${EPUB_NS}" xmlns:xlink="${XLINK_NS}"><head><title>${escapeXml(chapterTitle)}</title>` +
      `<meta charset="utf-8"/></head><body><h1>${escapeXml(chapterTitle)}</h1>${sanitizeHtmlToXhtml(chapter.content)}</body></html>`);
  });
  return zip.generateAsync({ type: 'blob', mimeType: EPUB_MIMETYPE });
}
