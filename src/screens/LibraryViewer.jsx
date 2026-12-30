import { useEffect, useMemo, useState } from 'react';
import { Appbar } from '../components/chrome.jsx';
import Icon from '../components/Icon.jsx';
import { getChapters } from '../lib/db.js';
import {
  createEpubBlob, epubEligibility, filterLibraryWorks, formatLinksText, selectLibraryWorks,
} from '../lib/exports.js';

const sourceNames = {
  ao3: 'AO3',
  royalroad: 'Royal Road',
  scribblehub: 'Scribble Hub',
  books: 'Goodreads',
  upload: 'Uploaded file',
};

function getTags(work) {
  return (Array.isArray(work.tags) ? work.tags : [])
    .map((tag) => (typeof tag === 'string' ? tag : (tag && (tag.t || tag.name)) || '').trim())
    .filter(Boolean);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function safeFilename(title, extension) {
  const base = (title || 'Bookcache export')
    .normalize('NFKD')
    .replace(/[^\w -]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .slice(0, 80) || 'Bookcache-export';
  return `${base}.${extension}`;
}

async function deliverEpubs(files) {
  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare && typeof File !== 'undefined') {
    const sharedFiles = files.map(({ blob, filename }) => new File([blob], filename, { type: 'application/epub+zip' }));
    if (navigator.canShare({ files: sharedFiles })) {
      await navigator.share({ title: 'Bookcache EPUB exports', files: sharedFiles });
      return 'shared';
    }
  }
  for (const { blob, filename } of files) downloadBlob(blob, filename);
  return 'downloaded';
}

function copyText(value) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
  const field = document.createElement('textarea');
  field.value = value;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Clipboard access is unavailable.');
  return Promise.resolve();
}

function cacheLabel(record) {
  if (!record) return 'Checking chapters…';
  if (record.error) return 'Cache unavailable';
  if (!record.total || !record.withBody) return 'Metadata only';
  if (record.withBody === record.total) return `${record.total} chapter${record.total === 1 ? '' : 's'} cached`;
  return `${record.withBody}/${record.total} chapters cached`;
}

export function LibraryViewerScreen({ works = [], nav }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [follow, setFollow] = useState('all');
  const [sort, setSort] = useState('title');
  const [tag, setTag] = useState('');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [metadata, setMetadata] = useState(false);
  const [inventory, setInventory] = useState({});
  const [inventoryError, setInventoryError] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setInventory({});
    setInventoryError('');
    Promise.all((works || []).map(async (work) => {
      try {
        const chapters = await getChapters(work.id);
        const withBody = chapters.filter((chapter) => String(chapter.content || '').trim()).length;
        return [work.id, { total: chapters.length, withBody }];
      } catch {
        return [work.id, { error: true }];
      }
    })).then((entries) => {
      if (!active) return;
      const next = Object.fromEntries(entries);
      setInventory(next);
      if (Object.values(next).some((item) => item.error)) setInventoryError('Chapter availability could not be read for some works.');
    }).catch((cause) => {
      if (active) setInventoryError(cause?.message || 'Could not read the chapter cache.');
    });
    return () => { active = false; };
  }, [works]);

  const tags = useMemo(() => {
    const unique = new Map();
    for (const work of works || []) {
      for (const label of getTags(work)) {
        const key = label.toLowerCase();
        if (!unique.has(key)) unique.set(key, label);
      }
    }
    return [...unique.values()].sort((a, b) => a.localeCompare(b));
  }, [works]);
  const filtered = useMemo(() => filterLibraryWorks(works, {
    query, status, follow, tags: tag ? [tag] : [], sort,
  }), [works, query, status, follow, tag, sort]);
  const selected = useMemo(() => selectLibraryWorks(works, selectedIds), [works, selectedIds]);
  const eligibleSelected = selected.filter((work) => {
    const cache = inventory[work.id];
    return cache && !cache.error && cache.total > 0 && cache.total === cache.withBody;
  });

  const selectFiltered = () => setSelectedIds((current) => new Set([...current, ...filtered.map((work) => work.id)]));
  const clearSelection = () => setSelectedIds(new Set());
  const toggleSelected = (id) => setSelectedIds((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const getExportWorks = (scope) => scope === 'filtered' ? filtered : selected;
  const saveLinks = (scope) => {
    const content = formatLinksText(getExportWorks(scope), { includeMetadata: metadata });
    if (!content) {
      setError('There are no URLs to export in that selection.');
      setMessage('');
      return;
    }
    downloadBlob(new Blob([content], { type: 'text/plain;charset=utf-8' }), 'bookcache-links.txt');
    setError('');
    setMessage('Links file downloaded.');
  };
  const copyLinks = async (scope) => {
    const content = formatLinksText(getExportWorks(scope), { includeMetadata: metadata });
    if (!content) {
      setError('There are no URLs to copy in that selection.');
      setMessage('');
      return;
    }
    try {
      await copyText(content);
      setError('');
      setMessage('Links copied to clipboard.');
    } catch (cause) {
      setError(cause?.message || 'Could not copy links.');
      setMessage('');
    }
  };
  const exportEpubs = async () => {
    setBusy('epub');
    setError('');
    setMessage('');
    const files = [];
    const skipped = [];
    try {
      for (const work of selected) {
        const chapters = await getChapters(work.id);
        const result = epubEligibility(work, chapters);
        if (!result.eligible) {
          skipped.push(`${work.title}: ${result.reason}`);
          continue;
        }
        files.push({ blob: await createEpubBlob(work, chapters), filename: safeFilename(work.title, 'epub') });
      }
      if (!files.length) {
        setError(skipped.length ? skipped.join(' ') : 'Select at least one work with cached chapters.');
        return;
      }
      const method = await deliverEpubs(files);
      const skippedText = skipped.length ? ` ${skipped.length} metadata-only or incomplete work(s) skipped.` : '';
      setMessage(`${files.length} EPUB${files.length === 1 ? '' : 's'} ${method}.${skippedText}`);
    } catch (cause) {
      setError(cause?.message || 'Could not export EPUBs.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="screen view-enter">
      <Appbar large title="Library viewer" sub={`${works.length} saved works`}
        actions={[{ icon: 'solar:arrow-left-linear', onClick: nav.pop }]} />
      <div className="scroll lv-scroll">
        <div className="lv-filters">
          <label className="searchfield lv-search">
            <Icon icon="solar:magnifer-linear" size={18} color="var(--text-tertiary)" />
            <input aria-label="Search library" placeholder="Search title, author, source, tag…" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="lv-selects">
            <label><span>Status</span><select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option><option value="ongoing">Ongoing</option><option value="complete">Complete</option>
            </select></label>
            <label><span>Follow</span><select value={follow} onChange={(event) => setFollow(event.target.value)}>
              <option value="all">All</option><option value="following">Following</option><option value="not-following">Not followed</option>
            </select></label>
            <label><span>Sort by</span><select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="title">Title A–Z</option><option value="author">Author</option><option value="source">Source</option>
              <option value="added">Recently added</option><option value="status">Status</option>
            </select></label>
            <label><span>Tag filter</span><select value={tag} onChange={(event) => setTag(event.target.value)}>
              <option value="">All tags</option>{tags.map((name) => <option key={name} value={name}>{name}</option>)}
            </select></label>
          </div>
          <div className="lv-selection">
            <span>{filtered.length} shown · {selectedIds.size} selected</span>
            <button className="btn btn-surface" onClick={selectFiltered}>Select filtered</button>
            <button className="btn btn-surface" onClick={clearSelection}>Clear</button>
          </div>
        </div>

        <section className="lv-export" aria-label="Export library">
          <div className="lv-export-title"><Icon icon="solar:export-linear" size={19} /><strong>Export</strong></div>
          <label className="lv-metadata"><input type="checkbox" checked={metadata} onChange={(event) => setMetadata(event.target.checked)} />
            Add metadata header/comments to links</label>
          <div className="lv-export-actions">
            <button className="btn btn-surface" disabled={!selected.length} onClick={() => saveLinks('selected')}>Links: selected</button>
            <button className="btn btn-surface" disabled={!selected.length} onClick={() => copyLinks('selected')}>Copy selected</button>
            <button className="btn btn-surface" disabled={!filtered.length} onClick={() => saveLinks('filtered')}>Links: all filtered</button>
            <button className="btn btn-surface" disabled={!filtered.length} onClick={() => copyLinks('filtered')}>Copy filtered</button>
            <button className="btn btn-primary" disabled={!eligibleSelected.length || busy === 'epub'} onClick={exportEpubs}>
              {busy === 'epub' ? 'Preparing EPUBs…' : `Export EPUBs (${eligibleSelected.length})`}
            </button>
          </div>
          <p className="lv-hint">EPUB export includes cached chapter text only. Metadata-only and partially cached works are not exported as full books.</p>
        </section>

        {inventoryError && <p className="lv-alert" role="status">{inventoryError}</p>}
        {error && <p className="lv-alert" role="alert">{error}</p>}
        {message && <p className="lv-message" role="status">{message}</p>}
        {filtered.length ? (
          <div className="lv-list">
            {filtered.map((work) => {
              const href = work.url || work.sourceUrl || work.externalUrl || '';
              const safeUrl = (() => {
                try { const parsed = new URL(href); return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : ''; }
                catch { return ''; }
              })();
              const cache = inventory[work.id];
              return (
                <article className="lv-row" key={work.id}>
                  <input aria-label={`Select ${work.title}`} type="checkbox" checked={selectedIds.has(work.id)} onChange={() => toggleSelected(work.id)} />
                  <div className="lv-work">
                    <div className="lv-work-heading">
                      <strong>{work.title || 'Untitled'}</strong>
                      <button className="lv-open" onClick={() => nav.push('detail', { work })}>Details</button>
                    </div>
                    <div className="lv-sub">{work.author || 'Unknown author'} · {sourceNames[work.source] || work.source || 'Unknown source'}</div>
                    {safeUrl && <a className="lv-url" href={safeUrl} target="_blank" rel="noopener noreferrer">{safeUrl}</a>}
                    <div className="lv-badges">
                      <span className={`lv-badge ${work.status === 'complete' ? 'complete' : 'ongoing'}`}>{work.status === 'complete' ? 'Complete' : 'Ongoing'}</span>
                      <span className="lv-badge">{work.follow ? 'Following' : 'Not followed'}</span>
                      <span className="lv-badge">{getTags(work).length} tags</span>
                      <span className={`lv-badge ${cache?.withBody && cache.withBody === cache.total ? 'cached' : 'metadata'}`}>{cacheLabel(cache)}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : <p className="lv-empty">No works match these filters.</p>}
      </div>
    </div>
  );
}
