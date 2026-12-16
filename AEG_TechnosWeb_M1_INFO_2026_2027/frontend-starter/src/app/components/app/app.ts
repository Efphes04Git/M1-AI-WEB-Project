import { Component, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../shared/services/auth.service';
import { AppLanguage, LanguageService } from '../../shared/services/language.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, TranslatePipe],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class AppComponent {
  readonly auth = inject(AuthService);
  readonly language = inject(LanguageService);
  readonly languageMenuOpen = signal(false);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);

  constructor() {
    this.document.documentElement.lang = this.language.language();
  }

  selectLanguage(language: AppLanguage): void {
    const changed = this.language.language() !== language;
    this.language.setLanguage(language);
    this.document.documentElement.lang = language;
    this.languageMenuOpen.set(false);
    if (changed) {
      window.location.reload();
    }
  }

  toggleLanguageMenu(): void {
    this.languageMenuOpen.update((open) => !open);
  }

  logout(): void {
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}
