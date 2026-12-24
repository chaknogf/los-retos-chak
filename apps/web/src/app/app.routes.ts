import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { WsService } from './core/ws.service';
import { LobbyComponent } from './features/lobby/lobby.component';
import { HostComponent } from './features/host/host.component';
import { PlayComponent } from './features/play/play.component';

const inviteRouteGuard: CanActivateFn = route => {
  const ws = inject(WsService);
  const router = inject(Router);
  const code = route.paramMap.get('code')?.toUpperCase() ?? '';
  const isHostRoute = route.routeConfig?.path === 'host/:code';
  const session = ws.me();
  const allowed = isHostRoute
    ? ws.isHost() && session?.code === code
    : !!session?.playerId && session.code === code;

  // Return a UrlTree from the guard rather than navigating inside a component
  // constructor; this keeps deep-link navigation atomic and avoids a blank outlet.
  return allowed ? true : router.createUrlTree(['/'], { queryParams: { code } });
};

export const routes: Routes = [
  { path: '', component: LobbyComponent },
  { path: 'host/:code', component: HostComponent, canActivate: [inviteRouteGuard] },
  { path: 'play/:code', component: PlayComponent, canActivate: [inviteRouteGuard] },
  { path: '**', redirectTo: '' },
];
