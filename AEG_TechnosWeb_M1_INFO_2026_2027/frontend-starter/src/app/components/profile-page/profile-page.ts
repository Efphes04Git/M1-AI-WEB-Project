import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../../shared/services/auth.service';
import { LanguageService } from '../../shared/services/language.service';
import { apiErrorMessage } from '../../shared/utils/api-error';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  imports: [ReactiveFormsModule, TranslatePipe],
  templateUrl: './profile-page.html',
  styleUrl: './profile-page.css',
})
export class ProfilePageComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly language = inject(LanguageService);
  readonly error = signal('');
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(80)],
    }),
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.error.set('');
    this.loading.set(true);
    this.auth.profile().subscribe({
      next: (user) => {
        this.loading.set(false);
        this.form.setValue({ name: user.name });
      },
      error: (error: unknown) => {
        console.error('[ProfilePage] Profile loading failed', error);
        this.loading.set(false);
        this.error.set(
          this.language.translate(apiErrorMessage(error, 'Unable to load your profile.')),
        );
      },
    });
  }

  save(): void {
    this.error.set('');

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(this.language.translate('Please enter a valid name.'));
      return;
    }

    this.saving.set(true);
    this.auth.update(this.form.getRawValue().name.trim()).subscribe({
      next: (user) => {
        console.debug('[ProfilePage] Profile saved', user.id);
        this.saving.set(false);
      },
      error: (error: unknown) => {
        console.error('[ProfilePage] Profile update failed', error);
        this.saving.set(false);
        this.error.set(
          this.language.translate(apiErrorMessage(error, 'Unable to save your profile.')),
        );
      },
    });
  }
}
