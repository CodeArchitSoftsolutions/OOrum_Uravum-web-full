'use client';

import { useRef, useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import MediaPickerModal, { uploadMediaFile, validateMediaFile, UPLOADS_BASE, type MediaItem } from './MediaPickerModal';

interface Props {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  rows?: number;
}

type EditorView = 'write' | 'preview';

interface ToolbarState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeThrough: boolean;
  insertUnorderedList: boolean;
  insertOrderedList: boolean;
  justifyCenter: boolean;
  justifyRight: boolean;
}

const EMPTY_TOOLBAR_STATE: ToolbarState = {
  bold: false, italic: false, underline: false, strikeThrough: false,
  insertUnorderedList: false, insertOrderedList: false,
  justifyCenter: false, justifyRight: false,
};

function ToolbarButton({ onClick, title, active, children }: {
  onClick: () => void; title: string; active?: boolean; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={`px-2 py-1 text-xs rounded transition-colors ${
        active ? 'bg-blue-600 text-white' : 'hover:bg-gray-200 text-gray-700'
      }`}
    >
      {children}
    </button>
  );
}

const isValidUrl = (url: string): boolean => {
  try {
    const u = new URL(url);
    return ['http:', 'https:', 'mailto:'].includes(u.protocol);
  } catch {
    return false;
  }
};

const htmlToText = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

export default function RichTextEditor({ value, onChange, placeholder = 'Write content...', rows = 10 }: Props) {
  const editorRef = useRef<HTMLDivElement>(null);
  const isInternalChange = useRef(false);
  const savedRange = useRef<Range | null>(null);
  const { token } = useAuth();

  const [view, setView] = useState<EditorView>('write');
  const [expanded, setExpanded] = useState(false);
  const [formats, setFormats] = useState<ToolbarState>(EMPTY_TOOLBAR_STATE);

  // Link dialog
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkText, setLinkText] = useState('');
  const [linkNewTab, setLinkNewTab] = useState(true);
  const [linkError, setLinkError] = useState('');

  // Image dialog
  const [imageOpen, setImageOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState('');
  const [imageUploading, setImageUploading] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const imageFileRef = useRef<HTMLInputElement>(null);

  // Only set innerHTML from outside when value changes externally (e.g. loading edit form)
  useEffect(() => {
    if (isInternalChange.current) {
      isInternalChange.current = false;
      return;
    }
    if (editorRef.current && editorRef.current.innerHTML !== value) {
      editorRef.current.innerHTML = value;
    }
  }, [value]);

  const emitChange = useCallback(() => {
    if (editorRef.current) {
      isInternalChange.current = true;
      onChange(editorRef.current.innerHTML);
    }
  }, [onChange]);

  // ── Selection helpers ──────────────────────────────────────────────────────
  // execCommand works on the live selection; dialogs steal focus, so we stash
  // the Range and restore it before inserting.

  const saveSelection = useCallback(() => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRange.current = sel.getRangeAt(0).cloneRange();
    }
  }, []);

  const restoreSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || !savedRange.current || !editorRef.current) return;
    try {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
      editorRef.current.focus();
    } catch {
      // Range may reference detached nodes after a re-render — ignore.
    }
  }, []);

  const selectedText = useCallback((): string => {
    try {
      return savedRange.current ? savedRange.current.toString() : '';
    } catch {
      return '';
    }
  }, []);

  // ── Toolbar commands ───────────────────────────────────────────────────────

  const refreshFormats = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    const focused = el === document.activeElement || (sel?.anchorNode && el.contains(sel.anchorNode));
    if (!focused) return;
    setFormats({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
      strikeThrough: document.queryCommandState('strikeThrough'),
      insertUnorderedList: document.queryCommandState('insertUnorderedList'),
      insertOrderedList: document.queryCommandState('insertOrderedList'),
      justifyCenter: document.queryCommandState('justifyCenter'),
      justifyRight: document.queryCommandState('justifyRight'),
    });
  }, []);
  const refreshFormatsRef = useRef(refreshFormats);
  refreshFormatsRef.current = refreshFormats;

  useEffect(() => {
    document.addEventListener('selectionchange', refreshFormats);
    return () => document.removeEventListener('selectionchange', refreshFormats);
  }, [refreshFormats]);

  const exec = useCallback((command: string, val?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, val);
    emitChange();
    refreshFormatsRef.current?.();
  }, [emitChange]);

  // ── Link dialog ────────────────────────────────────────────────────────────

  const openLinkDialog = useCallback(() => {
    saveSelection();
    setLinkUrl('');
    setLinkText(selectedText());
    setLinkNewTab(true);
    setLinkError('');
    setLinkOpen(true);
  }, [saveSelection, selectedText]);

  const applyLink = useCallback(() => {
    const url = linkUrl.trim();
    if (!isValidUrl(url)) {
      setLinkError('Enter a valid URL (https://…, mailto:…).');
      return;
    }
    const text = linkText.trim() || url;
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const html = `<a href="${esc(url)}"${linkNewTab && url.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(text)}</a>`;
    restoreSelection();
    document.execCommand('insertHTML', false, html);
    emitChange();
    setLinkOpen(false);
  }, [linkUrl, linkText, linkNewTab, restoreSelection, emitChange]);

  // ── Image dialog ───────────────────────────────────────────────────────────

  const openImageDialog = useCallback(() => {
    saveSelection();
    setImageUrl('');
    setImageError('');
    setImageOpen(true);
  }, [saveSelection]);

  const insertImageUrl = useCallback((url: string) => {
    if (!isValidUrl(url)) {
      setImageError('Enter a valid image URL (https://…).');
      return;
    }
    restoreSelection();
    document.execCommand('insertImage', false, url);
    emitChange();
    setImageOpen(false);
    setShowMediaPicker(false);
  }, [restoreSelection, emitChange]);

  const handleImageFile = useCallback(async (file: File) => {
    if (!token) return;
    const err = validateMediaFile(file);
    if (err) { setImageError(err); return; }
    setImageError('');
    setImageUploading(true);
    try {
      const item = await uploadMediaFile(file, token, () => {});
      insertImageUrl(`${UPLOADS_BASE}${item.mediumUrl || item.largeUrl || item.originalUrl}`);
    } catch (e) {
      setImageError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setImageUploading(false);
      if (imageFileRef.current) imageFileRef.current.value = '';
    }
  }, [token, insertImageUrl]);

  const handleMediaPick = useCallback((url: string, _item: MediaItem) => {
    insertImageUrl(url);
  }, [insertImageUrl]);

  // ── Stats ──────────────────────────────────────────────────────────────────

  const text = htmlToText(value);
  const words = text ? text.split(/\s+/).length : 0;
  const chars = text.length;
  const readMinutes = Math.max(1, Math.ceil(words / 200));

  const dialogInput = 'w-full border rounded px-3 py-2 text-sm';
  const primaryBtn = 'bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-medium hover:bg-blue-700 disabled:opacity-50';
  const ghostBtn = 'bg-gray-100 text-gray-700 px-3 py-1.5 rounded text-xs font-medium hover:bg-gray-200';

  return (
    <div className="border rounded-lg overflow-hidden bg-white">
      {/* Toolbar */}
      <div className={`flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b bg-gray-50 ${view === 'preview' ? 'opacity-50 pointer-events-none' : ''}`}>
        <ToolbarButton onClick={() => exec('bold')} title="Bold (Ctrl+B)" active={formats.bold}>
          <span className="font-bold">B</span>
        </ToolbarButton>
        <ToolbarButton onClick={() => exec('italic')} title="Italic (Ctrl+I)" active={formats.italic}>
          <span className="italic">I</span>
        </ToolbarButton>
        <ToolbarButton onClick={() => exec('underline')} title="Underline (Ctrl+U)" active={formats.underline}>
          <span className="underline">U</span>
        </ToolbarButton>
        <ToolbarButton onClick={() => exec('strikeThrough')} title="Strikethrough" active={formats.strikeThrough}>
          <span className="line-through">S</span>
        </ToolbarButton>

        <div className="w-px h-5 bg-gray-300 mx-1" />

        <ToolbarButton onClick={() => exec('formatBlock', 'h2')} title="Heading 2">
          H2
        </ToolbarButton>
        <ToolbarButton onClick={() => exec('formatBlock', 'h3')} title="Heading 3">
          H3
        </ToolbarButton>
        <ToolbarButton onClick={() => exec('formatBlock', 'h4')} title="Heading 4">
          H4
        </ToolbarButton>
        <ToolbarButton onClick={() => exec('formatBlock', 'p')} title="Paragraph">
          P
        </ToolbarButton>

        <div className="w-px h-5 bg-gray-300 mx-1" />

        <ToolbarButton onClick={() => exec('insertUnorderedList')} title="Bullet List" active={formats.insertUnorderedList}>
          • List
        </ToolbarButton>
        <ToolbarButton onClick={() => exec('insertOrderedList')} title="Numbered List" active={formats.insertOrderedList}>
          1. List
        </ToolbarButton>
        <ToolbarButton onClick={() => exec('formatBlock', 'blockquote')} title="Blockquote">
          &ldquo; Quote
        </ToolbarButton>

        <div className="w-px h-5 bg-gray-300 mx-1" />

        <ToolbarButton onClick={openLinkDialog} title="Insert Link">
          🔗 Link
        </ToolbarButton>
        <ToolbarButton onClick={openImageDialog} title="Insert Image">
          🖼️ Image
        </ToolbarButton>

        <div className="w-px h-5 bg-gray-300 mx-1" />

        <ToolbarButton onClick={() => exec('justifyLeft')} title="Align Left">⬅</ToolbarButton>
        <ToolbarButton onClick={() => exec('justifyCenter')} title="Align Center" active={formats.justifyCenter}>⬛</ToolbarButton>
        <ToolbarButton onClick={() => exec('justifyRight')} title="Align Right" active={formats.justifyRight}>➡</ToolbarButton>

        <div className="w-px h-5 bg-gray-300 mx-1" />

        <ToolbarButton onClick={() => exec('undo')} title="Undo (Ctrl+Z)">↩</ToolbarButton>
        <ToolbarButton onClick={() => exec('redo')} title="Redo (Ctrl+Y)">↪</ToolbarButton>
        <ToolbarButton onClick={() => exec('removeFormat')} title="Clear Formatting">✕ Clear</ToolbarButton>
      </div>

      {/* View switcher */}
      <div className="flex items-center justify-between px-2 py-1 border-b bg-white">
        <div className="flex gap-1" role="tablist" aria-label="Editor view">
          {(['write', 'preview'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`px-3 py-1 text-xs rounded capitalize ${
                view === v ? 'bg-gray-800 text-white' : 'text-gray-500 hover:bg-gray-100'
              }`}
            >
              {v === 'write' ? 'Write' : 'Preview'}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="text-xs text-gray-500 hover:text-gray-700 px-2 py-1 rounded hover:bg-gray-100"
          title={expanded ? 'Exit focus mode' : 'Focus mode — larger editing area'}
        >
          {expanded ? '⤡ Exit focus' : '⤢ Focus'}
        </button>
      </div>

      {/* Editable area — kept mounted (hidden, not unmounted) when Preview is
          active so switching views never wipes the DOM, the caret, or the
          browser's undo history. */}
      <div className={view === 'write' ? 'relative' : 'hidden'}>
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={() => { emitChange(); refreshFormats(); }}
          onKeyUp={refreshFormats}
          onMouseUp={refreshFormats}
          className={`px-4 py-3 text-sm outline-none prose prose-sm max-w-none ${expanded ? 'min-h-[65vh] overflow-y-auto' : ''}`}
          style={expanded ? undefined : { minHeight: `${(rows || 10) * 1.5}em` }}
          data-placeholder={placeholder}
        />

          {/* Link dialog */}
          {linkOpen && (
            <div className="absolute left-2 top-2 z-20 w-72 rounded-lg border bg-white p-3 shadow-xl" role="dialog" aria-label="Insert link">
              <p className="text-xs font-semibold mb-2">Insert link</p>
              <input
                autoFocus
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
                placeholder="Link text"
                className={`${dialogInput} mb-2`}
                aria-label="Link text"
              />
              <input
                value={linkUrl}
                onChange={(e) => { setLinkUrl(e.target.value); setLinkError(''); }}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), applyLink())}
                placeholder="https://…"
                className={`${dialogInput} mb-2`}
                aria-label="Link URL"
              />
              <label className="flex items-center gap-2 text-xs text-gray-600 mb-2">
                <input type="checkbox" checked={linkNewTab} onChange={(e) => setLinkNewTab(e.target.checked)} />
                Open in new tab
              </label>
              {linkError && <p className="text-red-600 text-xs mb-2">{linkError}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setLinkOpen(false)} className={ghostBtn}>Cancel</button>
                <button type="button" onClick={applyLink} className={primaryBtn}>Insert</button>
              </div>
            </div>
          )}

          {/* Image dialog */}
          {imageOpen && (
            <div className="absolute left-2 top-2 z-20 w-80 rounded-lg border bg-white p-3 shadow-xl" role="dialog" aria-label="Insert image">
              <p className="text-xs font-semibold mb-2">Insert image</p>
              <input
                type="file"
                accept="image/*"
                ref={imageFileRef}
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageFile(f); }}
              />
              <div className="flex gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => imageFileRef.current?.click()}
                  disabled={imageUploading}
                  className={`${ghostBtn} flex-1`}
                >
                  {imageUploading ? 'Uploading…' : 'Upload file'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowMediaPicker(true)}
                  className={`${ghostBtn} flex-1`}
                >
                  Media library
                </button>
              </div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs text-gray-400">or URL</span>
                <input
                  value={imageUrl}
                  onChange={(e) => { setImageUrl(e.target.value); setImageError(''); }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), insertImageUrl(imageUrl.trim()))}
                  placeholder="https://…"
                  className={`${dialogInput} flex-1`}
                  aria-label="Image URL"
                />
                <button type="button" onClick={() => insertImageUrl(imageUrl.trim())} className={primaryBtn}>Add</button>
              </div>
              {imageError && <p className="text-red-600 text-xs">{imageError}</p>}
              <div className="flex justify-end">
                <button type="button" onClick={() => { setImageOpen(false); setShowMediaPicker(false); }} className={ghostBtn}>Close</button>
              </div>
            </div>
          )}
      </div>

      {/* Preview — pure render of `value`, safe to mount/unmount freely */}
      {view === 'preview' && (
        <div
          className={`px-4 py-3 text-sm prose prose-sm max-w-none ${expanded ? 'min-h-[65vh]' : ''}`}
          style={expanded ? undefined : { minHeight: `${(rows || 10) * 1.5}em` }}
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: value || '<p class="text-gray-400">Nothing to preview yet.</p>' }}
        />
      )}

      {/* Status bar */}
      <div className="flex items-center justify-between px-3 py-1.5 border-t bg-gray-50 text-[11px] text-gray-500">
        <span>
          {words.toLocaleString()} words · {chars.toLocaleString()} chars · ~{readMinutes} min read
        </span>
        <span>{view === 'preview' ? 'Preview — not editable' : 'Ctrl+B/I/U for bold, italic, underline'}</span>
      </div>

      <style>{`
        [contenteditable]:empty:before {
          content: attr(data-placeholder);
          color: #9ca3af;
          pointer-events: none;
        }
        .prose img { max-width: 100%; height: auto; }
      `}</style>

      {/* Media library picker (renders above everything) */}
      {showMediaPicker && (
        <MediaPickerModal
          prefer="large"
          onSelect={handleMediaPick}
          onClose={() => setShowMediaPicker(false)}
        />
      )}
    </div>
  );
}
