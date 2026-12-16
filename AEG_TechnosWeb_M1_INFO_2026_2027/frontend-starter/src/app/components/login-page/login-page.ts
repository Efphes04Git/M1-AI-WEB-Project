import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../shared/services/auth.service';
import { LanguageService } from '../../shared/services/language.service';
import { apiErrorMessage } from '../../shared/utils/api-error';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe],
  templateUrl: './login-page.html',
  styleUrl: './login-page.css',
})
export class LoginPageComponent {
  private readonly auth = inject(AuthService);
  private readonly language = inject(LanguageService);
  private readonly router = inject(Router);

  readonly error = signal('');
  readonly submitting = signal(false);
  readonly form = new FormGroup({
    email: new FormControl('demo@example.com', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('Demo1234!', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });

  submit(): void {
    this.error.set('');

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(
        this.language.translate('Please enter a valid email address and password.'),
      );
      return;
    }

    const values = this.form.getRawValue();
    this.submitting.set(true);
    this.auth.login(values.email, values.password).subscribe({
      next: () => {
        console.debug('[LoginPage] Login successful');
        this.submitting.set(false);
        void this.router.navigateByUrl('/tracks');
      },
      error: (error: unknown) => {
        console.error('[LoginPage] Login failed', error);
        this.submitting.set(false);
        this.error.set(
          this.language.translate(apiErrorMessage(error, 'Unable to log in. Please try again.')),
        );
      },
    });
  }
}
