import { Routes } from '@angular/router';
import { authGuard } from './shared/guards/auth.guard';
import { LoginPageComponent } from './components/login-page/login-page';
import { ProfilePageComponent } from './components/profile-page/profile-page';
import { RegisterPageComponent } from './components/register-page/register-page';
import { TracksPageComponent } from './components/tracks-page/tracks-page';
import { AudioEditorComponent } from './components/audio-editor/audio-editor';
import { GestureAudioEditorComponent } from './components/gesture-audio-editor/gesture-audio-editor';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'tracks' },
  { path: 'login', component: LoginPageComponent },
  { path: 'register', component: RegisterPageComponent },
  { path: 'profile', component: ProfilePageComponent, canActivate: [authGuard] },
  { path: 'tracks', component: TracksPageComponent, canActivate: [authGuard] },
  { path: 'editor', component: AudioEditorComponent, canActivate: [authGuard] },
  { path: 'editor/gestures', component: GestureAudioEditorComponent, canActivate: [authGuard] },
  { path: '**', redirectTo: 'tracks' },
];
