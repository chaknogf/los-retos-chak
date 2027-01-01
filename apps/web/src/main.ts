import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { inject } from '@vercel/analytics';
import { App } from './app/app';
import { routes } from './app/app.routes';

inject();

bootstrapApplication(App, { providers: [provideRouter(routes)] }).catch(console.error);
