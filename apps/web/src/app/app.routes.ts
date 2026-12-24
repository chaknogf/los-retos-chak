import { Routes } from '@angular/router';
import { LobbyComponent } from './features/lobby/lobby.component';
import { HostComponent } from './features/host/host.component';
import { PlayComponent } from './features/play/play.component';

export const routes: Routes = [
  { path: '', component: LobbyComponent },
  { path: 'host/:code', component: HostComponent },
  { path: 'play/:code', component: PlayComponent },
  { path: '**', redirectTo: '' },
];
