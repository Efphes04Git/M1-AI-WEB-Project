import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LanguageService } from './language.service';

describe('LanguageService', () => {
  let service: LanguageService;

  beforeEach(() => {
    localStorage.removeItem('gpc_language');
    TestBed.configureTestingModule({});
    service = TestBed.inject(LanguageService);
  });

  afterEach(() => {
    localStorage.removeItem('gpc_language');
  });

  it('defaults to English and translates text after switching to French', () => {
    expect(service.language()).toBe('en');
    expect(service.translate('Backing tracks')).toBe('Backing tracks');

    service.setLanguage('fr');

    expect(service.translate('Backing tracks')).toBe('Pistes d’accompagnement');
    expect(service.locale()).toBe('fr-FR');
  });

  it('persists the selected language and safely falls back for unknown text', () => {
    service.setLanguage('fr');

    expect(localStorage.getItem('gpc_language')).toBe('fr');
    expect(service.translate('A track title supplied by a user')).toBe(
      'A track title supplied by a user',
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    service = TestBed.inject(LanguageService);

    expect(service.language()).toBe('fr');
  });
});
