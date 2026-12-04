import { describe, it, expect } from 'vitest';
import { seoFields, stripHtml, metaDescription, metaKeywords } from './seo';

const article = {
  title: 'தமிழ் செய்திகள் மற்றும் Lokavumiyamthu Sigaram Seithikal',
  content:
    '<p>முதல் வாக்கியம் இங்கே உள்ளது. இரண்டாவது வாக்கியம் makeoverppukalkaludan!</p>' +
    '<p>' + 'நீளமான '.repeat(80) + '</p>',
  excerpt: null,
  category: { name: 'செய்திகள்' },
  tags: [{ tag: { name: 'அரசியல்' } }, { tag: { name: 'ந Goodreads' } }],
};

describe('stripHtml', () => {
  it('removes tags and decodes entities', () => {
    expect(stripHtml('<p>Hello &amp; <b>world</b></p>')).toBe('Hello & world');
  });
});

describe('metaDescription', () => {
  it('prefers excerpt when present', () => {
    expect(metaDescription({ ...article, excerpt: '<p>சுருக்கம்.</p>' })).toBe('சுருக்கம்.');
  });
  it('derives from content and cuts at sentence boundary', () => {
    const d = metaDescription(article);
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d).toContain('முதல் வாக்கியம்');
  });
});

describe('seoFields', () => {
  it('fills all three fields', () => {
    const f = seoFields(article);
    expect(f.metaTitle.length).toBeLessThanOrEqual(60);
    expect(f.metaDescription.length).toBeGreaterThan(0);
    expect(f.metaKeywords).toContain('செய்திகள்');
    expect(f.metaKeywords).toContain('அரசியல்');
  });
  it('dedupes keywords case-insensitively', () => {
    const k = metaKeywords({
      title: 't', content: 'c',
      category: { name: 'Tech' },
      tags: [{ name: 'tech' }, { name: 'AI' }],
    });
    expect(k).toBe('Tech, AI');
  });
});
