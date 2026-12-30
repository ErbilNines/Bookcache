import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { DOMParser } from 'linkedom';
import {
  createEpubBlob, epubEligibility, filterLibraryWorks, formatLinksText,
  sanitizeHtmlToXhtml, selectLibraryWorks,
} from './exports.js';

before(() => { globalThis.DOMParser = DOMParser; });

const sampleWorks = [
  { id: 'ao3-1', title: 'Blue Story', author: 'A. Writer', source: 'ao3', url: 'https://example.test/work/1', status: 'ongoing', follow: true, tags: [{ t: 'Found Family' }] },
  { id: 'rr-2', title: 'Amber Tale', author: 'B. Writer', source: 'royalroad', url: 'https://example.test/work/2', status: 'complete', follow: false, tags: ['Adventure'] },
];

test('filterLibraryWorks supports query, status, follow, tags, and sort', () => {
  assert.deepEqual(filterLibraryWorks(sampleWorks, { query: 'blue', status: 'ongoing', follow: 'following', tags: ['found family'] }).map((w) => w.id), ['ao3-1']);
  assert.deepEqual(filterLibraryWorks(sampleWorks, { status: 'complete', follow: 'not-following', sort: 'author' }).map((w) => w.id), ['rr-2']);
  assert.deepEqual(filterLibraryWorks(sampleWorks, { query: 'royalroad' }).map((w) => w.id), ['rr-2']);
});

test('selectLibraryWorks selects ids or returns all filtered works', () => {
  assert.deepEqual(selectLibraryWorks(sampleWorks, new Set(['rr-2'])).map((w) => w.id), ['rr-2']);
  assert.deepEqual(selectLibraryWorks(sampleWorks.slice(0, 1), new Set(), 'filtered').map((w) => w.id), ['ao3-1']);
});

test('formatLinksText deduplicates normalized URLs and optionally adds metadata', () => {
  const works = [
    { title: 'First', author: 'Reader', url: 'https://example.test/work/1/#chapter-2' },
    { title: 'Duplicate', url: 'https://example.test/work/1/' },
    { title: 'Case-sensitive path', url: 'https://example.test/Work/1' },
    { title: 'No URL' },
  ];
  assert.equal(formatLinksText(works), 'https://example.test/work/1\nhttps://example.test/Work/1\n');
  assert.equal(formatLinksText(works, { includeMetadata: true }),
    '# Bookcache library links\n# First — Reader\nhttps://example.test/work/1\n# Case-sensitive path\nhttps://example.test/Work/1\n');
});

test('sanitizeHtmlToXhtml removes active content and emits well-formed XHTML fragments', () => {
  const result = sanitizeHtmlToXhtml('<p onclick="run()">Hello<br><a href="javascript:run()">bad</a><script>alert(1)</script><img src="https://remote.test/a.jpg" onerror="run()"></p>');
  assert.equal(result, '<p>Hello<br/><a>bad</a><img/></p>');
  assert.equal(sanitizeHtmlToXhtml('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0"/></svg>\u0001'), '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0"></path></svg>');
});

test('EPUB eligibility rejects metadata-only and partial chapter caches', () => {
  assert.deepEqual(epubEligibility(sampleWorks[0], []), {
    eligible: false, reason: 'Metadata only — no cached chapter text.',
  });
  assert.equal(epubEligibility(sampleWorks[0], [{ content: '<p>text</p>' }, { content: '' }]).eligible, false);
  assert.equal(epubEligibility(sampleWorks[0], [{ content: '<p>text</p>' }]).eligible, true);
});

test('createEpubBlob packages an EPUB 3 archive with stored mimetype and chapter XHTML', async () => {
  const blob = await createEpubBlob({ id: 'id-1', title: 'A <Book>', author: 'Author', language: 'en' }, [
    { n: 2, title: 'Second', content: '<p>Two &amp; three</p>' },
    { n: 1, title: 'First', content: '<p>One</p>' },
  ]);
  const bytes = await blob.arrayBuffer();
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files);
  assert.equal(names[0], 'mimetype');
  assert.equal(new DataView(bytes).getUint16(8, true), 0);
  assert.ok(zip.file('META-INF/container.xml'));
  assert.ok(zip.file('OEBPS/content.opf'));
  assert.ok(zip.file('OEBPS/nav.xhtml'));
  assert.match(await zip.file('OEBPS/chapter-0001.xhtml').async('string'), /<title>First<\/title>/);
  assert.match(await zip.file('OEBPS/chapter-0002.xhtml').async('string'), /Two &amp; three/);
  assert.match(await zip.file('OEBPS/content.opf').async('string'), /A &lt;Book&gt;/);
  for (const name of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/chapter-0001.xhtml', 'OEBPS/chapter-0002.xhtml']) {
    const xml = await zip.file(name).async('string');
    assert.equal(new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror'), null, `${name} is well-formed XML`);
  }
});
