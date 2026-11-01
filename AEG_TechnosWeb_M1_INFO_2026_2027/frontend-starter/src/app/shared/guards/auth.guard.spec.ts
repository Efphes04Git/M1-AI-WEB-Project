import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LoginPageComponent } from '../../components/login-page/login-page';
import { authGuard } from './auth.guard';

describe('authGuard', () => {
  beforeEach(() => {
    localStorage.removeItem('gpc_token');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'protected',
            component: LoginPageComponent,
            canActivate: [authGuard],
          },
          { path: 'login', component: LoginPageComponent },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
  });

  afterEach(() => localStorage.removeItem('gpc_token'));

  it('redirects a user without a token to the login route', async () => {
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/protected');

    expect(TestBed.inject(Router).url).toBe('/login');
  });
});
