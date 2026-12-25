import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { STORE_LINK_PATTERNS, isValidStoreLink, normalizeStoreLink, storeLink, storeLinksError } from './storeLinks';

describe('links da loja nas Configurações', () => {
  it('recusa esquema perigoso, http e domínio de fora', () => {
    for (const bad of [
      'javascript:alert(1)',
      'JavaScript:alert(1)//instagram.com',
      'data:text/html,<script>alert(1)</script>',
      'http://instagram.com/mikma',
      'https://instagram.com.golpe.example/x',
      'https://instagram.com@golpe.example/',
      'https://golpe.example/instagram.com',
      'https://instagram.com/x"onmouseover="alert(1)',
      'https://instagram.com/<script>',
      'https://instagram.com/a b',
      `https://instagram.com/${'a'.repeat(600)}`,
    ]) {
      expect(isValidStoreLink('instagramUrl', bad), bad).toBe(false);
    }
    expect(isValidStoreLink('whatsappUrl', 'https://golpe.example/wa.me/5547')).toBe(false);
    expect(isValidStoreLink('googleReviewUrl', 'https://google.com.golpe.example/r')).toBe(false);
    expect(isValidStoreLink('googleBusinessUrl', 'http://maps.app.goo.gl/x')).toBe(false);
  });

  it('aceita os links de verdade e o campo vazio', () => {
    expect(isValidStoreLink('instagramUrl', '')).toBe(true);
    expect(isValidStoreLink('instagramUrl', 'https://instagram.com/mikmalencois')).toBe(true);
    expect(isValidStoreLink('instagramUrl', 'https://www.instagram.com/mikmalencois/?igsh=abc')).toBe(true);
    expect(isValidStoreLink('whatsappUrl', 'https://wa.me/5547999990000?text=Ol%C3%A1')).toBe(true);
    expect(isValidStoreLink('whatsappUrl', 'https://api.whatsapp.com/send?phone=5547999990000')).toBe(true);
    expect(isValidStoreLink('googleReviewUrl', 'https://g.page/r/abc123/review')).toBe(true);
    expect(isValidStoreLink('googleBusinessUrl', 'https://maps.app.goo.gl/AbC123')).toBe(true);
    expect(isValidStoreLink('googleBusinessUrl', 'https://www.google.com.br/maps/place/Mikma')).toBe(true);
  });

  it('normaliza esquema e domínio colados com maiúscula', () => {
    expect(normalizeStoreLink('  Https://Instagram.com/MikmaLencois ')).toBe('https://instagram.com/MikmaLencois');
    expect(isValidStoreLink('instagramUrl', normalizeStoreLink('Https://WWW.Instagram.com/x'))).toBe(true);
  });

  it('erro do salvamento e link mostrado no site', () => {
    expect(storeLinksError({ instagramUrl: 'javascript:alert(1)' })).toMatch(/Instagram/);
    expect(storeLinksError({ instagramUrl: 'https://instagram.com/m', whatsappUrl: '' })).toBeNull();
    expect(storeLink('instagramUrl', 'javascript:alert(1)')).toBe('');
    expect(storeLink('instagramUrl', 'https://instagram.com/m')).toBe('https://instagram.com/m');
  });

  it('firestore.rules usa as mesmas expressões', () => {
    const rules = readFileSync('firestore.rules', 'utf8').replace(/\\\\/g, '\\');
    const path = STORE_LINK_PATTERNS.instagramUrl.replace('https://(www\\.)?instagram\\.com', '');
    expect(rules).toContain(`let path = "${path}"`);
    for (const p of Object.values(STORE_LINK_PATTERNS)) {
      expect(rules, p).toContain(`"${p.replace(path, '')}"`);
    }
  });
});
