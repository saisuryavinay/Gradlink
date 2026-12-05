import { describe, expect, it } from 'vitest';
import { normalizeApiBaseUrl, normalizeSocketBaseUrl } from './api';

describe('normalizeApiBaseUrl', () => {
  it('adds the /api suffix to a bare backend URL', () => {
    expect(normalizeApiBaseUrl('https://gradlink-backend-3ade.onrender.com')).toBe(
      'https://gradlink-backend-3ade.onrender.com/api'
    );
  });

  it('leaves a configured API URL unchanged', () => {
    expect(normalizeApiBaseUrl('https://gradlink-backend-3ade.onrender.com/api')).toBe(
      'https://gradlink-backend-3ade.onrender.com/api'
    );
  });

  it('strips trailing slashes before appending /api', () => {
    expect(normalizeApiBaseUrl('http://localhost:5000/')).toBe('http://localhost:5000/api');
  });
});

describe('normalizeSocketBaseUrl', () => {
  it('uses explicit VITE_SOCKET_URL when provided and strips trailing slash or /api', () => {
    expect(
      normalizeSocketBaseUrl(
        'https://gradlink-backend-3ade.onrender.com/',
        'https://other.example.com/api'
      )
    ).toBe('https://gradlink-backend-3ade.onrender.com');

    expect(
      normalizeSocketBaseUrl(
        'https://gradlink-backend-3ade.onrender.com/api/',
        'http://localhost:5000/api'
      )
    ).toBe('https://gradlink-backend-3ade.onrender.com');
  });

  it('falls back to normalized VITE_API_URL without /api when VITE_SOCKET_URL is omitted', () => {
    expect(
      normalizeSocketBaseUrl('', 'https://gradlink-backend-3ade.onrender.com/api')
    ).toBe('https://gradlink-backend-3ade.onrender.com');
  });
});
