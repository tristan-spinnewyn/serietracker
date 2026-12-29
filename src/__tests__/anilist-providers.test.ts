import { describe, it, expect } from 'vitest';
import { parseAnilistProviders, parseAnilistProviderLinks, stripHtml } from '@/lib/anilist/client';

const link = (site: string, type = 'STREAMING', url = `https://${site.toLowerCase()}.com/anime/123`) =>
  ({ site, type, url });

describe('parseAnilistProviders', () => {
  it('mappe Crunchyroll vers crunchyroll', () => {
    expect(parseAnilistProviders([link('Crunchyroll')])).toEqual(['crunchyroll']);
  });

  it('mappe ADN vers adn', () => {
    expect(parseAnilistProviders([link('ADN')])).toEqual(['adn']);
    expect(parseAnilistProviders([link('Animation Digital Network')])).toEqual(['adn']);
  });

  it('mappe Netflix, Disney Plus, Amazon Prime Video', () => {
    const result = parseAnilistProviders([
      link('Netflix'),
      link('Disney Plus'),
      link('Amazon Prime Video'),
    ]);
    expect(result).toContain('netflix');
    expect(result).toContain('disney');
    expect(result).toContain('prime');
  });

  it('ignore les liens non-STREAMING', () => {
    expect(parseAnilistProviders([link('Crunchyroll', 'INFO')])).toEqual([]);
    expect(parseAnilistProviders([link('Netflix', 'SOCIAL')])).toEqual([]);
  });

  it('ignore les sites inconnus', () => {
    expect(parseAnilistProviders([link('UnknownSite')])).toEqual([]);
  });

  it('déduplique les providers', () => {
    const result = parseAnilistProviders([link('Crunchyroll'), link('Crunchyroll')]);
    expect(result).toEqual(['crunchyroll']);
  });

  it('retourne [] pour un tableau vide', () => {
    expect(parseAnilistProviders([])).toEqual([]);
  });
});

describe('parseAnilistProviderLinks', () => {
  it('extrait l\'URL pour un lien STREAMING connu', () => {
    const url = 'https://www.crunchyroll.com/re-zero';
    const result = parseAnilistProviderLinks([{ site: 'Crunchyroll', type: 'STREAMING', url }]);
    expect(result).toEqual({ crunchyroll: url });
  });

  it('ignore les liens sans URL', () => {
    const result = parseAnilistProviderLinks([{ site: 'Crunchyroll', type: 'STREAMING', url: undefined }]);
    expect(result).toEqual({});
  });

  it('ignore les liens non-STREAMING', () => {
    const result = parseAnilistProviderLinks([{ site: 'Crunchyroll', type: 'INFO', url: 'https://cr.com' }]);
    expect(result).toEqual({});
  });

  it('ignore les sites inconnus', () => {
    const result = parseAnilistProviderLinks([{ site: 'Inconnu', type: 'STREAMING', url: 'https://x.com' }]);
    expect(result).toEqual({});
  });

  it('fusionne plusieurs providers', () => {
    const result = parseAnilistProviderLinks([
      { site: 'Crunchyroll', type: 'STREAMING', url: 'https://cr.com/anime' },
      { site: 'ADN', type: 'STREAMING', url: 'https://adn.com/anime' },
    ]);
    expect(result).toEqual({
      crunchyroll: 'https://cr.com/anime',
      adn: 'https://adn.com/anime',
    });
  });

  it('retourne {} pour un tableau vide', () => {
    expect(parseAnilistProviderLinks([])).toEqual({});
  });

  it('drops non-https and invalid provider URLs', () => {
    const result = parseAnilistProviderLinks([
      { site: 'Crunchyroll', type: 'STREAMING', url: 'javascript:alert(1)' },
      { site: 'Netflix', type: 'STREAMING', url: 'http://netflix.com/title/1' },
      { site: 'ADN', type: 'STREAMING', url: 'not-a-url' },
      { site: 'Disney Plus', type: 'STREAMING', url: 'https://www.disneyplus.com/series/1' },
    ]);
    expect(result).toEqual({ disney: 'https://www.disneyplus.com/series/1' });
  });
});

describe('stripHtml', () => {
  it('nettoie les balises HTML simples', () => {
    expect(stripHtml('Un résumé <b>avec du gras</b> et <br>des retours.')).toBe('Un résumé avec du gras et des retours.');
  });

  it('nettoie les balises imbriquées récursives', () => {
    expect(stripHtml('<script<script>>alert(1)</script>')).toBe('alert(1)');
  });

  it('gère null, undefined et les chaînes vides', () => {
    expect(stripHtml(null)).toBeNull();
    expect(stripHtml(undefined)).toBeNull();
    expect(stripHtml('')).toBeNull();
    expect(stripHtml('   <br/>  ')).toBeNull();
  });
});
