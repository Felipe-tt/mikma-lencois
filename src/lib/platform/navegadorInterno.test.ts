import { describe, expect, it } from 'vitest';

import { navegadorInterno } from './navegadorInterno';

const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const SAFARI_IOS =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

describe('navegadorInterno', () => {
  it('reconhece o navegador de dentro do Instagram, Facebook e TikTok', () => {
    for (const ua of [
      `${SAFARI_IOS.replace(' Safari/604.1', '')} Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; pt_BR; pt; scale=3.00; 1179x2556)`,
      'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.48.82;]',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.98;FBBV/601612510]',
      'Mozilla/5.0 (Linux; Android 13; moto g) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 trill_340005 BytedanceWebview/d8a21c6 musical_ly_2023405030',
    ]) {
      expect(navegadorInterno(ua), ua).toBe(true);
    }
  });

  it('reconhece a WebView genérica do Android', () => {
    expect(navegadorInterno(CHROME_ANDROID.replace('Pixel 7)', 'Pixel 7; wv)'))).toBe(true);
  });

  it('não confunde com o navegador de verdade', () => {
    for (const ua of [
      CHROME_ANDROID,
      SAFARI_IOS,
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      '',
    ]) {
      expect(navegadorInterno(ua), ua).toBe(false);
    }
  });
});
