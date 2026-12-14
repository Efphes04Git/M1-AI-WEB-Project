import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../shared/services/auth.service';
import { LanguageService } from '../../shared/services/language.service';
import { apiErrorMessage } from '../../shared/utils/api-error';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe],
  templateUrl: './register-page.html',
  styleUrl: './register-page.css',
})
export class RegisterPageComponent {
  private readonly auth = inject(AuthService);
  private readonly language = inject(LanguageService);
  private readonly router = inject(Router);

  readonly error = signal('');
  readonly submitting = signal(false);
  readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(80)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(8)],
    }),
  });

  submit(): void {
    this.error.set('');

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(
        this.language.translate('Please complete all fields with valid values.'),
      );
      return;
    }

    const values = this.form.getRawValue();
    this.submitting.set(true);
    this.auth.register(values.name.trim(), values.email.trim(), values.password).subscribe({
      next: () => {
        console.debug('[RegisterPage] Registration successful');
        this.submitting.set(false);
        void this.router.navigateByUrl('/profile');
      },
      error: (error: unknown) => {
        console.error('[RegisterPage] Registration failed', error);
        this.submitting.set(false);
        this.error.set(
          this.language.translate(
            apiErrorMessage(error, 'Unable to create the account. Please try again.'),
          ),
        );
      },
    });
  }
}
